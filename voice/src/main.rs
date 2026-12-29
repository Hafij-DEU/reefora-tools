// SPDX-License-Identifier: GPL-3.0-only
//! Speaks for the Reefora Tools extension. It only listens on this computer,
//! only answers that extension, and stops when it was not used for a while.
//!
//! `POST /say/VOICE` with a sentence gives its sound as WAV, `POST /ready` tells
//! that it is here.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::fd::{AsRawFd, FromRawFd};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::time::Duration;
use std::{env, fs, io};

const ADDRESS: &str = "127.0.0.1:47831";
const EXTENSION: &str = include_str!("../../packaging/EXTENSION_ID");
const VOICES: &[(&str, &str)] = &[("amy", "en_US-amy-medium"), ("ryan", "en_US-ryan-high")];
const LONGEST: usize = 4000;
/// Gives the memory back after this time.
const REST: Duration = Duration::from_secs(90);

/// A running Piper with one voice.
struct Maker {
    child: Child,
    to: ChildStdin,
    from: BufReader<ChildStdout>,
}

impl Maker {
    fn new(base: &PathBuf, out: &PathBuf, model: &str) -> io::Result<Self> {
        let mut child = Command::new(base.join("piper"))
            .arg("--model").arg(base.join("voices").join(format!("{model}.onnx")))
            .arg("--espeak_data").arg(base.join("espeak-ng-data"))
            .arg("--output_dir").arg(out)
            .arg("--quiet")
            .env("LD_LIBRARY_PATH", base)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
            .spawn()?;
        let gone = || io::Error::other("no pipe");
        let to = child.stdin.take().ok_or_else(gone)?;
        let from = BufReader::new(child.stdout.take().ok_or_else(gone)?);
        Ok(Self { child, to, from })
    }

    fn say(&mut self, text: &str) -> io::Result<Vec<u8>> {
        writeln!(self.to, "{text}")?;
        self.to.flush()?;
        let mut file = String::new();
        if self.from.read_line(&mut file)? == 0 {
            return Err(io::Error::other("the voice stopped"));
        }
        let file = file.trim_end();
        let sound = fs::read(file)?;
        fs::remove_file(file)?;
        Ok(sound)
    }
}

impl Drop for Maker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct Request {
    path: String,
    body: Vec<u8>,
}

/// Reads a request, if it comes from the extension.
fn request(from: &TcpStream) -> Result<Request, u16> {
    let mut lines = BufReader::new(from.take(LONGEST as u64 + 16_384));
    let mut line = String::new();
    lines.read_line(&mut line).map_err(|_| 400u16)?;
    let mut words = line.split_whitespace();
    let (method, path) = (words.next().unwrap_or_default().to_owned(), words.next().unwrap_or_default().to_owned());
    let (mut origin, mut host, mut length) = (String::new(), String::new(), 0);
    loop {
        line.clear();
        if lines.read_line(&mut line).map_err(|_| 400u16)? == 0 {
            return Err(400);
        }
        let Some((name, value)) = line.trim_end().split_once(':') else { break };
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "origin" => value.clone_into(&mut origin),
            "host" => value.clone_into(&mut host),
            "content-length" => length = value.parse().map_err(|_| 400u16)?,
            _ => {}
        }
    }
    if origin != format!("chrome-extension://{}", EXTENSION.trim()) || host != ADDRESS {
        return Err(403);
    }
    if method != "POST" {
        return Err(405);
    }
    if length > LONGEST {
        return Err(413);
    }
    let mut body = vec![0; length];
    lines.read_exact(&mut body).map_err(|_| 400u16)?;
    Ok(Request { path, body })
}

struct Speaker {
    base: PathBuf,
    out: PathBuf,
    makers: HashMap<&'static str, Maker>,
}

impl Speaker {
    fn answer(&mut self, ask: &Request) -> Result<Vec<u8>, u16> {
        if ask.path == "/ready" {
            return if self.base.join("piper").is_file() { Ok(Vec::new()) } else { Err(503) };
        }
        let name = ask.path.strip_prefix("/say/").ok_or(404u16)?;
        let &(_, model) = VOICES.iter().find(|v| v.0 == name).ok_or(404u16)?;
        let text = std::str::from_utf8(&ask.body).map_err(|_| 400u16)?;
        // Each line is a sentence for Piper.
        let text = text.split(|c: char| c.is_whitespace() || c.is_control()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
        if !text.chars().any(char::is_alphanumeric) {
            return Err(400);
        }
        // Only one voice at a time is kept in memory.
        self.makers.retain(|k, _| *k == model);
        if !self.makers.contains_key(model) {
            let maker = Maker::new(&self.base, &self.out, model).map_err(|_| 503u16)?;
            self.makers.insert(model, maker);
        }
        let sound = self.makers.get_mut(model).ok_or(503u16)?.say(&text);
        sound.map_err(|_| {
            self.makers.clear();
            503
        })
    }
}

fn reply(mut to: &TcpStream, answer: Result<Vec<u8>, u16>) -> io::Result<()> {
    let (status, body) = match answer {
        Ok(body) => (200, body),
        Err(status) => (status, Vec::new()),
    };
    write!(to, "HTTP/1.1 {status} -\r\nContent-Type: audio/wav\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", body.len())?;
    to.write_all(&body)
}

/// The socket that systemd has opened, or an own one.
fn listener() -> io::Result<TcpListener> {
    let given = env::var("LISTEN_FDS").is_ok_and(|n| n == "1") && env::var("LISTEN_PID").is_ok_and(|p| p == std::process::id().to_string());
    if given {
        // SAFETY: systemd passes exactly one listening socket as number 3.
        return Ok(unsafe { TcpListener::from_raw_fd(3) });
    }
    TcpListener::bind(ADDRESS)
}

#[repr(C)]
struct PollFd {
    fd: i32,
    events: i16,
    revents: i16,
}
unsafe extern "C" {
    fn poll(fds: *mut PollFd, count: std::ffi::c_ulong, timeout: i32) -> i32;
}

/// Whether somebody asks before the time is over.
fn is_wanted(listener: &TcpListener) -> bool {
    let mut one = PollFd { fd: listener.as_raw_fd(), events: 1, revents: 0 };
    // SAFETY: `one` is a valid pollfd and lives during the call.
    unsafe { poll(&raw mut one, 1, REST.as_millis() as i32) > 0 }
}

fn main() -> io::Result<()> {
    let listener = listener()?;
    let base = env::var_os("REEFORA_SPEECH").map_or_else(|| PathBuf::from("/usr/lib/reefora-voice"), PathBuf::from);
    let run = env::var_os("XDG_RUNTIME_DIR").map_or_else(env::temp_dir, PathBuf::from);
    let out = run.join("reefora-voice");
    // What was left when it was stopped before.
    let _ = fs::remove_dir_all(&out);
    fs::create_dir_all(&out)?;
    let mut speaker = Speaker { base, out, makers: HashMap::new() };
    while is_wanted(&listener) {
        let Ok((stream, _)) = listener.accept() else { continue };
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let answer = request(&stream).and_then(|ask| speaker.answer(&ask));
        let _ = reply(&stream, answer);
    }
    speaker.makers.clear();
    fs::remove_dir_all(&speaker.out)
}
