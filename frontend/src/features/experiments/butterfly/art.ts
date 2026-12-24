import * as T from 'three/webgpu';

export const art = {
    palette: ['#002B0E', '#006B24', '#00FF41', '#39FF70', '#CEFFDA'],
    spacing: 0.058,
    veinSpacing: 0.032,
    bloom: 0.29,
    radius: 0.13,
    threshold: 0.23,
    exposure: 1.1,
    speed: 0.87,
    rain: { speed: 1.52, period: 3.15, tail: 0.84, gain: 1.05, bodySpeed: 1.86 },
    fieldOfView: 29,
    fill: 0.7,
    parallax: 0.32,
    damping: 3.1,
    drift: 0.09,
    turbulence: 0.26,
    drag: 1.8,
    particles: 900,
    mobileParticles: 360,
    pixels: 3500000,
};

export function atlas() {
    const canvas = document.createElement('canvas');

    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const kana = [
        '12 15 52 15 40 30 M31 24 Q31 47 17 51',
        '48 10 Q37 27 11 34 M33 26 33 53',
        '32 9 32 19 M13 30 13 19 51 19 Q49 45 23 52',
        '14 17 50 17 M32 17 32 47 M10 47 54 47',
        '11 22 53 22 M38 10 38 52 29 51 M36 23 Q24 40 11 44',
        '12 22 50 22 46 50 37 50 M31 10 Q30 41 13 51',
        '12 21 49 17 M10 36 53 31 M26 10 35 53',
        '27 10 Q22 25 12 30 M24 17 50 17 Q44 43 20 52',
        '20 11 Q18 23 10 31 M17 22 54 22 M39 22 Q38 45 22 52',
        '13 16 49 16 49 48 13 48',
        '10 24 54 24 M22 13 22 36 M42 11 Q45 44 24 52',
        '15 13 27 19 M11 28 23 34 M14 51 Q40 49 53 19',
        '14 15 46 15 Q36 40 10 51 M33 34 52 51',
        '10 26 53 20 43 35 M23 10 23 46 Q23 52 51 48',
        '13 14 23 29 M49 11 Q44 43 19 52',
        '27 10 12 31 M24 17 50 17 Q44 44 16 53 M21 27 38 37',
        '16 18 47 11 M10 30 53 30 M33 16 Q36 43 20 52',
        '11 18 17 30 M26 14 31 27 M51 15 Q47 44 22 52',
        '15 14 49 14 M10 28 54 28 M34 29 Q33 46 19 52',
        '22 10 22 53 M23 25 49 37',
        '10 25 54 25 M35 10 Q38 43 18 52',
        '15 17 49 17 M10 46 54 46',
        '15 15 48 15 Q41 42 13 52 M19 25 49 49',
        '27 10 36 15 M13 22 48 22 Q34 37 10 43 M32 35 32 54 M40 35 53 44',
        '46 11 Q40 42 14 52',
        '22 16 Q20 35 9 48 M39 15 54 47',
        '17 10 17 45 Q17 51 50 48 M17 30 48 19',
        '12 16 51 16 Q46 44 21 52',
        '10 34 25 17 54 46',
        '11 22 53 22 M32 10 32 52 25 51 M19 32 10 46 M44 32 54 46',
        '10 16 54 16 34 40 M21 28 43 51',
        '16 12 48 19 M18 28 44 34 M14 42 49 52',
    ];

    ctx.fillStyle = ctx.strokeStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.lineCap = 'square';
    ctx.font = 'bold 53px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < 64; i++) {
        ctx.save();
        ctx.translate((i % 8) * 64, Math.floor(i / 8) * 64);

        if (i < kana.length) {
            ctx.translate(64, 0);
            ctx.scale(-1, 1);
            ctx.stroke(new Path2D('M' + kana[i]));
        } else {
            ctx.fillText('0123456789ABCDEFHKMNRSTXYZ+=<>%#'[i - kana.length], 32, 34);
        }

        ctx.restore();
    }

    const map = new T.CanvasTexture(canvas);

    map.minFilter = T.LinearMipmapLinearFilter;
    map.anisotropy = 4;

    return map;
}
