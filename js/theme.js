// Runs before the page is drawn, so the saved theme never flashes.
document.documentElement.dataset.theme = localStorage.getItem('bss-theme') === 'light' ? 'light' : 'dark';
