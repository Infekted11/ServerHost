const viewer = document.querySelector('dialog');
const full = viewer.querySelector('img');
for (const link of document.querySelectorAll('.screen')) {
  link.addEventListener('click', event => {
    if (!viewer.showModal || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    full.src = link.href;
    full.alt = link.querySelector('img').alt;
    viewer.showModal();
    viewer.scrollTo(0, 0);
  });
}
viewer.addEventListener('click', event => {
  if (event.target === viewer) viewer.close();
});
