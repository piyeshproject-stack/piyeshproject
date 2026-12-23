/* ==========================================================================
 * Storefront In-Device WebP Image Converter
 * --------------------------------------------------------------------------
 * Converts JPG/PNG/BMP/AVIF files to compact WebP right inside the user's
 * browser before uploading (e.g. checkout payment screenshots). Skips SVG/GIF
 * to preserve vectors/animations and falls back to JPEG on legacy browsers.
 * ========================================================================== */
(function () {
    if (window.rxCompressToWebp) return;

    window.rxCompressToWebp = function (file, maxDim, quality) {
        return new Promise(function (resolve) {
            if (!file || typeof file !== 'object') return resolve(file);
            var type = String(file.type || '').toLowerCase();
            var name = String(file.name || 'image');
            if (!type.startsWith('image/') || type === 'image/svg+xml' || type === 'image/gif' || /\.(svg|gif)$/i.test(name)) {
                return resolve(file);
            }
            // Already small WebP? Skip re-encoding
            if ((type === 'image/webp' || /\.webp$/i.test(name)) && file.size <= 300 * 1024) {
                return resolve(file);
            }
            var limit = Number(maxDim) > 0 ? Number(maxDim) : 1280;
            var q = (Number(quality) > 0 && Number(quality) <= 1) ? Number(quality) : 0.82;

            var reader = new FileReader();
            reader.onerror = function () { resolve(file); };
            reader.onload = function () {
                var img = new Image();
                img.onerror = function () { resolve(file); };
                img.onload = function () {
                    var w = img.width || 1;
                    var h = img.height || 1;
                    if (w > limit || h > limit) {
                        if (w > h) {
                            h = Math.round((h * limit) / w);
                            w = limit;
                        } else {
                            w = Math.round((w * limit) / h);
                            h = limit;
                        }
                    }
                    var canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    var ctx = canvas.getContext('2d');
                    if (!ctx) return resolve(file);
                    ctx.drawImage(img, 0, 0, w, h);
                    var base = name.replace(/\.[^.]+$/, '') || 'image';
                    canvas.toBlob(function (blob) {
                        if (blob) {
                            resolve(new File([blob], base + '.webp', { type: 'image/webp' }));
                        } else {
                            canvas.toBlob(function (jpgBlob) {
                                if (jpgBlob) resolve(new File([jpgBlob], base + '.jpg', { type: 'image/jpeg' }));
                                else resolve(file);
                            }, 'image/jpeg', q);
                        }
                    }, 'image/webp', q);
                };
                img.src = String(reader.result || '');
            };
            reader.readAsDataURL(file);
        });
    };
})();
