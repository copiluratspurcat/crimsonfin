// CrimsonFin adapter: render PDF pages without enabling PDF scripting or external links.
import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = worker;
export async function makePDF(file, signal) {
    const task = pdfjs.getDocument({ ...(file.url ? { url: file.url, disableStream: true, disableAutoFetch: true, rangeChunkSize: 262144 } : { data: new Uint8Array(await file.arrayBuffer()) }), isEvalSupported: false, useSystemFonts: true });
    const cancel = () => { void task.destroy(); };
    signal?.addEventListener("abort", cancel, { once: true });
    const pdf = await task.promise;
    if (pdf.numPages > 10000) { await task.destroy(); throw new Error('PDF exceeds the page limit'); }
    const cache = new Map();
    const sections = Array.from({ length: pdf.numPages }, (_, i) => ({
        id: String(i), size: 1,
        async load() {
            if (cache.has(i)) return cache.get(i)[1];
            const page = await pdf.getPage(i + 1);
            const original = page.getViewport({ scale: 1 });
            const scale = Math.min(2, 2200 / Math.max(original.width, original.height));
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width; canvas.height = viewport.height;
            await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            const image = URL.createObjectURL(blob);
            const url = URL.createObjectURL(new Blob([`<!doctype html><html><head><meta name="viewport" content="width=${viewport.width}, height=${viewport.height}"></head><body style="margin:0"><img alt="Page ${i+1}" src="${image}" width="${viewport.width}" height="${viewport.height}"></body></html>`], { type: 'text/html' }));
            canvas.width = 0; canvas.height = 0; page.cleanup();
            cache.set(i, [image, url]);
            if (!signal?.aborted) for (const n of [i+1,i+2]) if(n < pdf.numPages) void pdf.getPage(n+1).then(p => p.getOperatorList()).catch(() => {});
            return url;
        },
        unload() { cache.get(i)?.forEach(u => URL.revokeObjectURL(u)); cache.delete(i); },
    }));
    return { sections, metadata: { title: file.name }, rendition: { layout: 'pre-paginated', spread: 'none' },
        toc: sections.map((s,i) => ({ label: `Page ${i+1}`, href: s.id })),
        resolveHref: href => ({ index: Number(href) }), splitTOCHref: href => [href, null], getTOCFragment: doc => doc.documentElement,
        destroy() { signal?.removeEventListener("abort", cancel); for (const s of sections) s.unload(); void task.destroy(); }
    };
}
