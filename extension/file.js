// SPDX-License-Identifier: GPL-3.0-only
// Shows a file from this computer. It stays on the computer.
const label = document.querySelector("label");

function show(file) {
  if (!file) return;
  // Pages would run with the rights of the extension.
  if (!/^(application\/pdf|text\/plain|image\/(png|jpeg|gif|webp)|video\/.+|audio\/.+)$/.test(file.type)) {
    label.querySelector("span").textContent = "This kind of file cannot be opened here.";
    return;
  }
  document.title = file.name;
  document.body.replaceChildren(Object.assign(document.createElement("iframe"), { src: URL.createObjectURL(file), title: file.name, allow: "fullscreen; autoplay" }));
}
label.querySelector("input").onchange = e => show(e.target.files[0]);
document.ondragover = e => e.preventDefault();
document.ondrop = e => {
  e.preventDefault();
  show(e.dataTransfer.files[0]);
};
