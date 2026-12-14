// Preload for the main window.
// Runs in an isolated world with Node.js access; the page itself has none.
window.addEventListener('DOMContentLoaded', () => {
    require('../twitch.js');
});
