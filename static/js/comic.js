import { bindModalClose, createModalOverlay, hideModalOverlay, showModalOverlay } from './modal.js';
import { getTemplateContent } from './template.js';
import { TEMPLATES } from './template-registry.js';
import { buildApiUrl } from './util.js';

export async function openComic(path) {
    const modal = createModalOverlay({
        className: 'comic-viewer',
        content: getTemplateContent(TEMPLATES.comicViewer),
    });
    const controller = new AbortController();
    const viewport = modal.querySelector('.comic-pages');
    const mode = modal.querySelector('.comic-mode');
    const status = viewport.querySelector('p');
    modal.querySelector('.dialog-title').textContent = path.split('/').pop();
    bindModalClose(modal, { onClose() {
        controller.abort();
        hideModalOverlay(modal);
        modal.remove();
    } });
    showModalOverlay(modal, { initialFocus: viewport });

    let pages;
    try {
        const response = await fetch(buildApiUrl('/api/files/cbz', { path }), { signal: controller.signal });
        if (!response.ok) throw new Error();
        pages = (await response.json()).data;
    } catch {
        status.textContent = 'Cannot open this CBZ. Check that it is a valid ZIP archive.';
        return;
    }
    if (!pages.length) {
        status.textContent = 'No supported images in this CBZ.';
        return;
    }
    const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    pages.sort((a, b) => order.compare(a.name, b.name));
    const slides = pages.map(({ index, name }, i) => {
        const slide = document.createElement('div');
        const image = new Image();
        image.alt = name;
        image.loading = 'lazy';
        image.onerror = () => { slide.textContent = `Cannot display page ${i + 1} · ${name}`; };
        image.src = buildApiUrl('/api/files/cbz', { path, page: index });
        slide.append(image);
        return slide;
    });
    const fragment = document.createDocumentFragment();
    slides.forEach(slide => fragment.append(slide));
    viewport.replaceChildren(fragment);
    const footer = modal.querySelector('footer');
    const [prev, next] = footer.querySelectorAll('button');
    const range = footer.querySelector('input');
    const count = footer.querySelector('output');
    range.max = pages.length;
    footer.hidden = false;
    let current = 0;

    function update(i) {
        current = i;
        range.value = i + 1;
        count.value = `${i + 1} / ${pages.length}`;
        prev.disabled = i === 0;
        next.disabled = i === pages.length - 1;
    }
    function go(i) {
        if (!slides[i]) return;
        update(i);
        slides[i].scrollIntoView({ block: 'start', inline: 'start' });
    }
    update(0);
    prev.onclick = () => go(current - 1);
    next.onclick = () => go(current + 1);
    range.oninput = () => go(range.valueAsNumber - 1);
    mode.onclick = () => {
        const vertical = viewport.classList.toggle('vertical');
        mode.setAttribute('aria-pressed', String(vertical));
        go(current);
    };
    // Handle one-finger page turns without competing with native scroll snapping.
    let start = null;
    viewport.addEventListener('touchstart', event => {
        start = event.touches.length === 1 && !viewport.classList.contains('vertical')
            ? event.touches[0] : null;
    }, { passive: true });
    viewport.addEventListener('touchcancel', () => { start = null; });
    viewport.addEventListener('touchend', event => {
        const origin = start;
        start = null;
        if (!origin || viewport.classList.contains('vertical')) return;
        const end = event.changedTouches[0];
        const dx = end.clientX - origin.clientX;
        const dy = end.clientY - origin.clientY;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
            go(current + (dx < 0 ? 1 : -1));
        }
    }, { passive: true });

    modal.onkeydown = event => {
        if (event.target === range || event.altKey || event.metaKey || event.ctrlKey) return;
        const targets = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: pages.length - 1 };
        if (!Object.hasOwn(targets, event.key)) return;
        event.preventDefault();
        go(targets[event.key]);
    };
    viewport.onscroll = () => {
        let i;
        if (viewport.classList.contains('vertical')) {
            // Track the page at the top, including a short final page.
            const bottom = viewport.scrollHeight - viewport.clientHeight;
            if (bottom > 0 && viewport.scrollTop >= bottom - 1) {
                i = slides.length - 1;
            } else {
                i = current;
                while (i > 0 && slides[i].offsetTop > viewport.scrollTop + 1) i--;
                while (i + 1 < slides.length && slides[i + 1].offsetTop <= viewport.scrollTop + 1) i++;
            }
        } else {
            i = Math.round(viewport.scrollLeft / viewport.clientWidth);
        }
        if (slides[i] && i !== current) update(i);
    };
}
