/**
 * Self-hosted ISO/IEC 18004 Pure-JS QR Code Encoder (Zero external APIs / Zero Worker calls)
 *
 * Implements standard QR Code (Byte mode, UTF-8, Versions 1-20, EC Levels L/M/Q/H,
 * all 8 mask patterns with ISO penalty scoring) based on the public-domain/MIT
 * Kazuhiko Arase specification tables. Default EC Level 'H' gives 30% error recovery
 * so a centered store logo badge scans cleanly on all phone cameras.
 */
(function (root) {
    'use strict';

    // ─── GF(256) Math (primitive polynomial 0x11D) ─────────────────────────
    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);
    for (var i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
    for (var i2 = 8; i2 < 256; i2++) {
        EXP_TABLE[i2] = EXP_TABLE[i2 - 4] ^ EXP_TABLE[i2 - 5] ^ EXP_TABLE[i2 - 6] ^ EXP_TABLE[i2 - 8];
    }
    for (var i3 = 0; i3 < 255; i3++) LOG_TABLE[EXP_TABLE[i3]] = i3;

    function glog(n) {
        if (n < 1) throw new Error('glog(' + n + ')');
        return LOG_TABLE[n];
    }
    function gexp(n) {
        while (n < 0) n += 255;
        while (n >= 256) n -= 255;
        return EXP_TABLE[n];
    }

    function Poly(num, shift) {
        var offset = 0;
        while (offset < num.length && num[offset] === 0) offset++;
        this.num = new Array(num.length - offset + shift);
        for (var i = 0; i < num.length - offset; i++) this.num[i] = num[i + offset];
        for (var j = num.length - offset; j < this.num.length; j++) this.num[j] = 0;
    }
    Poly.prototype.get = function (idx) { return this.num[idx]; };
    Poly.prototype.getLength = function () { return this.num.length; };
    Poly.prototype.multiply = function (e) {
        var num = new Array(this.getLength() + e.getLength() - 1).fill(0);
        for (var i = 0; i < this.getLength(); i++) {
            for (var j = 0; j < e.getLength(); j++) {
                num[i + j] ^= gexp(glog(this.get(i)) + glog(e.get(j)));
            }
        }
        return new Poly(num, 0);
    };
    Poly.prototype.mod = function (e) {
        if (this.getLength() - e.getLength() < 0) return this;
        var ratio = glog(this.get(0)) - glog(e.get(0));
        var num = this.num.slice();
        for (var i = 0; i < e.getLength(); i++) num[i] ^= gexp(glog(e.get(i)) + ratio);
        return new Poly(num, 0).mod(e);
    };

    function getErrorCorrectPoly(ecLen) {
        var a = new Poly([1], 0);
        for (var i = 0; i < ecLen; i++) a = a.multiply(new Poly([1, gexp(i)], 0));
        return a;
    }

    // ─── BitBuffer ─────────────────────────────────────────────────────────
    function BitBuffer() {
        this.buffer = [];
        this.length = 0;
    }
    BitBuffer.prototype.getLengthInBits = function () { return this.length; };
    BitBuffer.prototype.putBit = function (bit) {
        var bufIdx = Math.floor(this.length / 8);
        if (this.buffer.length <= bufIdx) this.buffer.push(0);
        if (bit) this.buffer[bufIdx] |= (0x80 >>> (this.length % 8));
        this.length++;
    };
    BitBuffer.prototype.put = function (num, length) {
        for (var i = 0; i < length; i++) this.putBit(((num >>> (length - i - 1)) & 1) === 1);
    };

    // ─── ISO/IEC 18004 Tables (Versions 1-20) ───────────────────────────────
    var ALIGN_POS = [
        [],
        [6, 18],
        [6, 22],
        [6, 26],
        [6, 30],
        [6, 34],
        [6, 22, 38],
        [6, 24, 42],
        [6, 26, 46],
        [6, 28, 50],
        [6, 30, 54],
        [6, 32, 58],
        [6, 34, 62],
        [6, 26, 46, 66],
        [6, 26, 48, 70],
        [6, 26, 50, 74],
        [6, 30, 54, 78],
        [6, 30, 56, 82],
        [6, 30, 58, 86],
        [6, 34, 62, 90]
    ];

    // [count, totalCodewords, dataCodewords] per RS block group for EC levels L(1), M(0), Q(3), H(2)
    var EC_LEVEL = { L: 1, M: 0, Q: 3, H: 2 };
    var RS_BLOCK_TABLE = [
        // V1 (L, M, Q, H)
        [1, 26, 19], [1, 26, 16], [1, 26, 13], [1, 26, 9],
        // V2
        [1, 44, 34], [1, 44, 28], [1, 44, 22], [1, 44, 16],
        // V3
        [1, 70, 55], [1, 70, 44], [2, 35, 17], [2, 35, 13],
        // V4
        [1, 100, 80], [2, 50, 32], [2, 50, 24], [4, 25, 9],
        // V5
        [1, 134, 108], [2, 67, 43], [2, 33, 15, 2, 34, 16], [2, 33, 11, 2, 34, 12],
        // V6
        [2, 86, 68], [4, 43, 27], [4, 43, 19], [4, 43, 15],
        // V7
        [2, 98, 78], [4, 49, 31], [2, 32, 14, 4, 33, 15], [4, 39, 13, 1, 40, 14],
        // V8
        [2, 121, 97], [2, 60, 38, 2, 61, 39], [4, 40, 18, 2, 41, 19], [4, 40, 14, 2, 41, 15],
        // V9
        [2, 146, 116], [3, 58, 36, 2, 59, 37], [4, 36, 16, 4, 37, 17], [4, 36, 12, 4, 37, 13],
        // V10
        [2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44], [6, 43, 19, 2, 44, 20], [6, 43, 15, 2, 44, 16],
        // V11
        [4, 101, 81], [1, 80, 50, 4, 81, 51], [4, 50, 22, 4, 51, 23], [3, 36, 12, 8, 37, 13],
        // V12
        [2, 116, 92, 2, 117, 93], [6, 58, 36, 2, 59, 37], [4, 46, 20, 6, 47, 21], [7, 42, 14, 4, 43, 15],
        // V13
        [4, 133, 107], [8, 59, 37, 1, 60, 38], [8, 44, 20, 4, 45, 21], [12, 33, 11, 4, 34, 12],
        // V14
        [3, 145, 115, 1, 146, 116], [4, 64, 40, 5, 65, 41], [11, 36, 16, 5, 37, 17], [11, 36, 12, 5, 37, 13],
        // V15
        [5, 109, 87, 1, 110, 88], [5, 65, 41, 5, 66, 42], [5, 54, 24, 7, 55, 25], [11, 36, 12, 7, 37, 13],
        // V16
        [5, 122, 98, 1, 123, 99], [7, 73, 45, 3, 74, 46], [15, 43, 19, 2, 44, 20], [3, 45, 15, 13, 46, 16],
        // V17
        [1, 135, 107, 5, 136, 108], [10, 74, 46, 1, 75, 47], [1, 50, 22, 15, 51, 23], [2, 42, 14, 17, 43, 15],
        // V18
        [5, 150, 120, 1, 151, 121], [9, 69, 43, 4, 70, 44], [17, 50, 22, 1, 51, 23], [2, 42, 14, 19, 43, 15],
        // V19
        [3, 141, 113, 4, 142, 114], [3, 70, 44, 11, 71, 45], [17, 47, 21, 4, 48, 22], [9, 39, 13, 16, 40, 14],
        // V20
        [3, 135, 107, 5, 136, 108], [3, 67, 41, 13, 68, 42], [15, 54, 24, 5, 55, 25], [15, 43, 15, 10, 44, 16]
    ];

    function getRSBlocks(typeNumber, ecLevelNum) {
        var offset = (ecLevelNum === EC_LEVEL.L) ? 0 : (ecLevelNum === EC_LEVEL.M) ? 1 : (ecLevelNum === EC_LEVEL.Q) ? 2 : 3;
        var row = RS_BLOCK_TABLE[(typeNumber - 1) * 4 + offset];
        var list = [];
        for (var i = 0; i < row.length / 3; i++) {
            var count = row[i * 3];
            var totalCount = row[i * 3 + 1];
            var dataCount = row[i * 3 + 2];
            for (var j = 0; j < count; j++) list.push({ totalCount: totalCount, dataCount: dataCount });
        }
        return list;
    }

    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | 1;
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | 1;
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    function getBCHDigit(data) {
        var digit = 0;
        while (data !== 0) { digit++; data >>>= 1; }
        return digit;
    }
    function getBCHTypeInfo(data) {
        var d = data << 10;
        while (getBCHDigit(d) - getBCHDigit(G15) >= 0) d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15)));
        return ((data << 10) | d) ^ G15_MASK;
    }
    function getBCHTypeNumber(data) {
        var d = data << 12;
        while (getBCHDigit(d) - getBCHDigit(G18) >= 0) d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18)));
        return (data << 12) | d;
    }

    function getMaskFn(pattern) {
        switch (pattern) {
            case 0: return function (i, j) { return (i + j) % 2 === 0; };
            case 1: return function (i) { return i % 2 === 0; };
            case 2: return function (i, j) { return j % 3 === 0; };
            case 3: return function (i, j) { return (i + j) % 3 === 0; };
            case 4: return function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; };
            case 5: return function (i, j) { return ((i * j) % 2) + ((i * j) % 3) === 0; };
            case 6: return function (i, j) { return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0; };
            case 7: return function (i, j) { return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0; };
            default: throw new Error('Bad maskPattern: ' + pattern);
        }
    }

    function utf8Bytes(str) {
        var out = [];
        for (var i = 0; i < str.length; i++) {
            var c = str.charCodeAt(i);
            if (c < 0x80) out.push(c);
            else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
            else if (c < 0xd800 || c >= 0xe000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
            else {
                i++;
                c = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
                out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
            }
        }
        return out;
    }

    function getLostPoint(modules, count) {
        var lost = 0;
        var row, col;
        // Rule 1: runs of 5+ same-color modules
        for (row = 0; row < count; row++) {
            for (col = 0; col < count; col++) {
                var same = 0, dark = modules[row][col];
                for (var r = -1; r <= 1; r++) {
                    if (row + r < 0 || count <= row + r) continue;
                    for (var c = -1; c <= 1; c++) {
                        if (col + c < 0 || count <= col + c) continue;
                        if (r === 0 && c === 0) continue;
                        if (dark === modules[row + r][col + c]) same++;
                    }
                }
                if (same > 5) lost += (3 + same - 5);
            }
        }
        // Rule 2: 2x2 blocks
        for (row = 0; row < count - 1; row++) {
            for (col = 0; col < count - 1; col++) {
                var cnt = (modules[row][col] ? 1 : 0) + (modules[row + 1][col] ? 1 : 0) +
                          (modules[row][col + 1] ? 1 : 0) + (modules[row + 1][col + 1] ? 1 : 0);
                if (cnt === 0 || cnt === 4) lost += 3;
            }
        }
        // Rule 3: finder-like 1:1:3:1:1 patterns
        for (row = 0; row < count; row++) {
            for (col = 0; col < count - 6; col++) {
                if (modules[row][col] && !modules[row][col + 1] && modules[row][col + 2] &&
                    modules[row][col + 3] && modules[row][col + 4] && !modules[row][col + 5] &&
                    modules[row][col + 6]) lost += 40;
            }
        }
        for (col = 0; col < count; col++) {
            for (row = 0; row < count - 6; row++) {
                if (modules[row][col] && !modules[row + 1][col] && modules[row + 2][col] &&
                    modules[row + 3][col] && modules[row + 4][col] && !modules[row + 5][col] &&
                    modules[row + 6][col]) lost += 40;
            }
        }
        // Rule 4: dark module ratio balance
        var darkCount = 0;
        for (col = 0; col < count; col++) for (row = 0; row < count; row++) if (modules[row][col]) darkCount++;
        lost += (Math.abs(100 * darkCount / count / count - 50) / 5) * 10;
        return lost;
    }

    function createDataBytes(typeNumber, ecLevelNum, bytes) {
        var rsBlocks = getRSBlocks(typeNumber, ecLevelNum);
        var buf = new BitBuffer();
        var ccLen = typeNumber < 10 ? 8 : 16;
        buf.put(4, 4); // Byte mode indicator
        buf.put(bytes.length, ccLen);
        for (var i = 0; i < bytes.length; i++) buf.put(bytes[i], 8);

        var totalDataCount = 0;
        for (var b = 0; b < rsBlocks.length; b++) totalDataCount += rsBlocks[b].dataCount;
        if (buf.getLengthInBits() > totalDataCount * 8) return null;

        if (buf.getLengthInBits() + 4 <= totalDataCount * 8) buf.put(0, 4);
        while (buf.getLengthInBits() % 8 !== 0) buf.putBit(false);
        while (buf.getLengthInBits() < totalDataCount * 8) {
            buf.put(0xEC, 8);
            if (buf.getLengthInBits() >= totalDataCount * 8) break;
            buf.put(0x11, 8);
        }

        var offset = 0, maxDc = 0, maxEc = 0;
        var dcdata = new Array(rsBlocks.length), ecdata = new Array(rsBlocks.length);
        for (var r = 0; r < rsBlocks.length; r++) {
            var dcCount = rsBlocks[r].dataCount;
            var ecCount = rsBlocks[r].totalCount - dcCount;
            if (dcCount > maxDc) maxDc = dcCount;
            if (ecCount > maxEc) maxEc = ecCount;
            dcdata[r] = new Array(dcCount);
            for (var x = 0; x < dcCount; x++) dcdata[r][x] = 0xff & buf.buffer[x + offset];
            offset += dcCount;
            var rsPoly = getErrorCorrectPoly(ecCount);
            var rawPoly = new Poly(dcdata[r], rsPoly.getLength() - 1);
            var modPoly = rawPoly.mod(rsPoly);
            ecdata[r] = new Array(rsPoly.getLength() - 1);
            for (var y = 0; y < ecdata[r].length; y++) {
                var modIdx = y + modPoly.getLength() - ecdata[r].length;
                ecdata[r][y] = (modIdx >= 0) ? modPoly.get(modIdx) : 0;
            }
        }
        var totalCodeCount = 0;
        for (var t = 0; t < rsBlocks.length; t++) totalCodeCount += rsBlocks[t].totalCount;
        var data = new Array(totalCodeCount), index = 0;
        for (var d = 0; d < maxDc; d++) for (var r1 = 0; r1 < rsBlocks.length; r1++) if (d < dcdata[r1].length) data[index++] = dcdata[r1][d];
        for (var e = 0; e < maxEc; e++) for (var r2 = 0; r2 < rsBlocks.length; r2++) if (e < ecdata[r2].length) data[index++] = ecdata[r2][e];
        return data;
    }

    function buildMatrix(typeNumber, ecLevelNum, data, maskPattern, test) {
        var count = typeNumber * 4 + 17;
        var modules = new Array(count);
        for (var r = 0; r < count; r++) modules[r] = new Array(count).fill(null);

        function setupProbe(row, col) {
            for (var dr = -1; dr <= 7; dr++) {
                if (row + dr <= -1 || count <= row + dr) continue;
                for (var dc = -1; dc <= 7; dc++) {
                    if (col + dc <= -1 || count <= col + dc) continue;
                    var on = (0 <= dr && dr <= 6 && (dc === 0 || dc === 6)) ||
                             (0 <= dc && dc <= 6 && (dr === 0 || dr === 6)) ||
                             (2 <= dr && dr <= 4 && 2 <= dc && dc <= 4);
                    modules[row + dr][col + dc] = on;
                }
            }
        }
        setupProbe(0, 0);
        setupProbe(count - 7, 0);
        setupProbe(0, count - 7);

        // Alignment patterns
        var pos = ALIGN_POS[typeNumber - 1];
        for (var ai = 0; ai < pos.length; ai++) {
            for (var aj = 0; aj < pos.length; aj++) {
                var ar = pos[ai], ac = pos[aj];
                if (modules[ar][ac] !== null) continue;
                for (var dr = -2; dr <= 2; dr++) {
                    for (var dc = -2; dc <= 2; dc++) {
                        modules[ar + dr][ac + dc] = (dr === -2 || dr === 2 || dc === -2 || dc === 2 || (dr === 0 && dc === 0));
                    }
                }
            }
        }

        // Timing patterns
        for (var tr = 8; tr < count - 8; tr++) if (modules[tr][6] === null) modules[tr][6] = (tr % 2 === 0);
        for (var tc = 8; tc < count - 8; tc++) if (modules[6][tc] === null) modules[6][tc] = (tc % 2 === 0);

        // Format info
        var fmtBits = getBCHTypeInfo((ecLevelNum << 3) | maskPattern);
        for (var fi = 0; fi < 15; fi++) {
            var fmod = (!test && ((fmtBits >> fi) & 1) === 1);
            if (fi < 6) modules[fi][8] = fmod;
            else if (fi < 8) modules[fi + 1][8] = fmod;
            else modules[count - 15 + fi][8] = fmod;
            if (fi < 8) modules[8][count - fi - 1] = fmod;
            else if (fi < 9) modules[8][15 - fi - 1 + 1] = fmod;
            else modules[8][15 - fi - 1] = fmod;
        }
        modules[count - 8][8] = !test;

        // Version info (V7+)
        if (typeNumber >= 7) {
            var vBits = getBCHTypeNumber(typeNumber);
            for (var vi = 0; vi < 18; vi++) {
                var vmod = (!test && ((vBits >> vi) & 1) === 1);
                modules[Math.floor(vi / 3)][vi % 3 + count - 8 - 3] = vmod;
                modules[vi % 3 + count - 8 - 3][Math.floor(vi / 3)] = vmod;
            }
        }

        // Data placement with mask evaluation
        var maskFn = getMaskFn(maskPattern);
        var inc = -1, row = count - 1, bitIdx = 7, byteIdx = 0;
        for (var col = count - 1; col > 0; col -= 2) {
            if (col === 6) col--;
            while (true) {
                for (var c = 0; c < 2; c++) {
                    if (modules[row][col - c] === null) {
                        var dark = false;
                        if (byteIdx < data.length) dark = (((data[byteIdx] >>> bitIdx) & 1) === 1);
                        if (maskFn(row, col - c)) dark = !dark;
                        modules[row][col - c] = dark;
                        bitIdx--;
                        if (bitIdx === -1) { byteIdx++; bitIdx = 7; }
                    }
                }
                row += inc;
                if (row < 0 || count <= row) { row -= inc; inc = -inc; break; }
            }
        }
        return { size: count, modules: modules };
    }

    function encode(text, ecLevelKey) {
        var ecKey = (ecLevelKey && EC_LEVEL[ecLevelKey] !== undefined) ? ecLevelKey : 'H';
        var ecLevelNum = EC_LEVEL[ecKey];
        var bytes = utf8Bytes(String(text || ''));

        var chosenVersion = 0, data = null;
        for (var v = 1; v <= 20; v++) {
            var candidate = createDataBytes(v, ecLevelNum, bytes);
            if (candidate) { chosenVersion = v; data = candidate; break; }
        }
        if (!data && ecKey !== 'M') {
            ecKey = 'M'; ecLevelNum = EC_LEVEL.M;
            for (var vm = 1; vm <= 20; vm++) {
                var cm = createDataBytes(vm, ecLevelNum, bytes);
                if (cm) { chosenVersion = vm; data = cm; break; }
            }
        }
        if (!data) throw new Error('QR payload too long for versions 1-20');

        // Choose lowest-penalty mask pattern across all 8 ISO masks
        var bestMask = 0, minLost = Infinity;
        for (var mp = 0; mp < 8; mp++) {
            var probe = buildMatrix(chosenVersion, ecLevelNum, data, mp, true);
            var lost = getLostPoint(probe.modules, probe.size);
            if (lost < minLost) { minLost = lost; bestMask = mp; }
        }
        var finalQr = buildMatrix(chosenVersion, ecLevelNum, data, bestMask, false);
        finalQr.version = chosenVersion;
        finalQr.ecLevel = ecKey;
        finalQr.maskPattern = bestMask;
        return finalQr;
    }

    var api = { encode: encode };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.RXQrGen = api;
})(typeof window !== 'undefined' ? window : globalThis);
