/* Pointer-driven 3D tilt for cards. Skipped on touch screens and for reduced-motion users. */
(function () {
    const fine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || calm) return;

    const SELECTOR = '.word-card, .film-quote-card, .word-extra-media';
    const MAX_TILT = 6;
    let frame = 0;

    document.addEventListener('pointermove', event => {
        const card = event.target.closest && event.target.closest(SELECTOR);
        if (!card) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            const box = card.getBoundingClientRect();
            const x = (event.clientX - box.left) / box.width;
            const y = (event.clientY - box.top) / box.height;
            card.style.setProperty('--ry', `${((x - 0.5) * 2 * MAX_TILT).toFixed(2)}deg`);
            card.style.setProperty('--rx', `${((0.5 - y) * 2 * MAX_TILT).toFixed(2)}deg`);
            card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
            card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        });
    }, { passive: true });

    document.addEventListener('pointerout', event => {
        const card = event.target.closest && event.target.closest(SELECTOR);
        if (!card || (event.relatedTarget && card.contains(event.relatedTarget))) return;
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
    }, { passive: true });
}());
