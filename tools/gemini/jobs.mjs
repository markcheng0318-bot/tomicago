// 要請 Gemini 重繪的素材清單：車輛（以真實車款為基準）、賽道周邊實景、賽道地圖插圖。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(here, 'tracks.json'), 'utf8'));

// 遊戲裡每一台車對應的真實車款（長寬高跟遊戲規格一致），顏色用遊戲裡的預設車色
export const CARS = {
  crown:    { real: '1980 Toyota Crown 2800 Royal Saloon (S130) four-door sedan', color: 'ivory white', note: '' },
  skyline:  { real: '1969 Nissan Skyline 2000GT (PGC10 "Hakosuka") four-door sedan', color: 'bright red with a thin white stripe along the body side', note: '' },
  civic:    { real: '1991 Honda Civic SiR-II (EG6) three-door hatchback', color: 'royal blue', note: '' },
  ae86:     { real: '1985 Toyota Corolla Levin AE86 (GT-APEX) two-door coupe with fixed headlights', color: 'white with black lower body and black hood (panda two-tone)', note: '' },
  bluebird: { real: '1980 Nissan Bluebird 910 four-door sedan', color: 'dark green', note: '' },
  familia:  { real: '1980 Mazda Familia (323, BD) three-door hatchback', color: 'amber orange', note: '' },
  galant:   { real: '1971 Mitsubishi Galant GTO MR two-door hardtop coupe', color: 'violet purple', note: '', bg: 'pure bright green background (#00FF00)' },  // 紫色車用綠幕，避免跟洋紅混在一起
  celica:   { real: '1981 Toyota Celica GT (A60) two-door notchback coupe with a separate trunk lid (not the liftback), retractable headlights', color: 'orange', note: '' },
  silvia:   { real: '1988 Nissan Silvia K\'s (S13) two-door coupe with pop-up-free fixed headlights', color: 'sky blue', note: '' },
  integra:  { real: '1995 Honda Integra Type R (DC2) three-door coupe with the large rear wing', color: 'red', note: '' },
  chaser:   { real: '1996 Toyota Chaser Tourer V (JZX100) four-door sedan', color: 'dark slate grey', note: '' },
  rx7:      { real: '1991 Mazda RX-7 (FD3S) two-door coupe with pop-up-free fixed headlights', color: 'bright yellow', note: '' },
  lancer:   { real: '1999 Mitsubishi Lancer Evolution VI (CP9A) four-door sedan with big rear wing', color: 'white with a thin blue stripe', note: '' },
  gtr:      { real: '1989 Nissan Skyline GT-R (BNR32) two-door coupe with rear wing', color: 'gunmetal grey with a thin red stripe', note: '' },
};
// 視角名稱＝「從這個視角看得到車子的哪一側」。遊戲裡車子右轉時，從後方看到它的左側，所以用 rearL。
export const CAR_VIEWS = {
  rear:    'viewed exactly from directly behind, perfectly symmetrical and centered, camera at bumper height so the rear face of the car fills the frame',
  rearL:   'viewed from the rear-left, a rear three-quarter angle about 25 degrees off the rear axis so the car\'s left side and its rear are both visible, camera at bumper height',
  rearR:   'viewed from the rear-right, a rear three-quarter angle about 25 degrees off the rear axis so the car\'s right side and its rear are both visible, camera at bumper height',
  front34: 'front three-quarter view from the front-left, slightly low hero angle, the whole car visible',
  side:    'pure side profile of the left side, exactly perpendicular camera, the whole car visible, wheels perfectly round',
};

export function carJobs(ids = Object.keys(CARS)) {
  const jobs = [];
  for (const id of ids) {
    const c = CARS[id]; if (!c) continue;
    for (const [view, desc] of Object.entries(CAR_VIEWS)) {
      jobs.push({
        kind: 'cars', id: `${id}/${view}`, aspect: view === 'side' || view === 'front34' ? '3:2' : '4:3',
        prompt: `Photorealistic studio photograph of a real ${c.real}, painted ${c.color}, stock factory condition, clean, ${desc}. Reproduce the exact body shape, proportions, headlights, grille, tail lights, bumpers, wheels and badges of this specific model and generation as built by the manufacturer. The car sits on a completely flat, solid, uniform ${c.bg || 'pure magenta background (#FF00FF)'} with no floor, no reflections, no shadow and no gradient. No text, no watermark, no people, no other objects. The whole car is fully inside the frame with a margin around it.`,
        out: `cars/${id}/${view}`,
      });
    }
  }
  return jobs;
}

// 賽道周邊實景（遠景全景，會當天空背景／遠景使用）
const CIRCUIT_SCENES = {
  melbourne: 'Albert Park Lake in Melbourne with the Melbourne CBD skyline (Eureka Tower, Rialto Towers) across the water, eucalyptus and palm trees, sailing boats, bright sunny day',
  suzuka: 'Suzuka Circuit in Mie, Japan: the famous Ferris wheel of Suzuka Circuit Park, grandstands, Japanese cedar and pine forested hills, light haze',
  shanghai: 'Shanghai International Circuit: the huge curved-roof main grandstand and pit building, very flat reclaimed suburban land with scattered low trees and a few low buildings on the horizon (the circuit is in Jiading, far from Pudong: NO skyscrapers, NO city skyline), slightly hazy sky',
  monaco: 'the Monte Carlo harbour (Port Hercule) in Monaco: luxury yachts, the Casino de Monte-Carlo, Hôtel de Paris, steep hillside apartment blocks climbing the hill, the Prince\'s Palace rock in the distance, Mediterranean blue sky',
  silverstone: 'Silverstone Circuit in England: the curved Wing pit building, large grandstands, flat green English countryside with hedgerows and tall floodlight masts, soft partly cloudy sky',
  singapore: 'the Singapore Marina Bay street circuit at night: Marina Bay Sands hotel with the rooftop SkyPark, the Singapore Flyer, the lotus-shaped ArtScience Museum, Gardens by the Bay Supertrees, glittering skyscrapers, floodlit night, deep blue-black sky',
  interlagos: 'Autódromo José Carlos Pace in São Paulo, Brazil: green rolling hills, lush tropical trees, packed grandstands with Brazilian flags, the Senna S area, warm sunlight',
  spa: 'Spa-Francorchamps in the Belgian Ardennes: steep forested hills of dark pine and beech, the Eau Rouge and Raidillon climb, grandstands, moody cloudy sky',
  monza: 'Autodromo Nazionale Monza in Italy: tall trees of the Royal Park of Monza, the old banked oval peeking through the forest, grandstands full of red Ferrari fans and Italian flags, clear sunny sky',
  vegas: 'the Las Vegas Strip at night: the Sphere, Bellagio fountains, Caesars Palace, the Eiffel Tower replica of Paris Las Vegas, neon billboards and casino towers, desert mountains on the horizon, dark night sky with colourful lights',
};
export function skyJobs(only) {
  const jobs = [];
  for (const t of data.tracks) {
    const scene = CIRCUIT_SCENES[t.id]; if (!scene || (only && !only.includes(t.id))) continue;
    jobs.push({ kind: 'sky', id: t.id, aspect: '21:9', out: `sky/${t.id}`, prompt: `A wide cinematic panoramic photograph, eye level view from track level looking toward the horizon, of ${scene}. The lower 25% of the image is an empty strip of asphalt-free flat ground or low grass (no road, no cars, no people) so it can be placed behind a race track; the horizon sits at about 70% of the image height. Real-world accurate architecture and landmarks, natural colours, no text, no logos, no watermark, no borders.` });
  }
  for (const t of data.touge) {
    if (only && !only.includes(t.id)) continue;
    const country = data.countries[t.country] || t.country;
    jobs.push({ kind: 'sky', id: t.id, aspect: '21:9', out: `sky/${t.id}`, prompt: `A wide cinematic panoramic photograph, eye level and looking straight toward the distant horizon (not looking down, no aerial view, no winding roads anywhere in the picture), of the real scenery of ${t.name} (${t.sub}), ${country}. ${t.desc} Real-world accurate landscape: the actual mountains, valleys, forests, terrain and vegetation of this place, appropriate season and light. The lower 25% of the image is an empty strip of roadside grass or rock (no road, no cars, no people) so it can be placed behind a road; the horizon sits at about 70% of the image height. Natural colours, no text, no logos, no watermark, no borders.` });
  }
  return jobs;
}

// 地圖插圖：把真實路線畫成線稿（refs.py 產生）當參考圖，請 Gemini 依這條線畫插圖
export function mapJobs(only) {
  const jobs = [];
  const all = [...data.tracks.map(t => ({ id: t.id, label: `${t.name} (${t.city}, ${t.country})` })), ...data.touge.map(t => ({ id: t.id, label: `${t.name} (${data.countries[t.country] || t.country})` }))];
  for (const t of all) {
    if (only && !only.includes(t.id)) continue;
    jobs.push({ kind: 'map', id: t.id, aspect: '1:1', out: `map/${t.id}`, ref: `ref/${t.id}.png`, prompt: `Turn the attached white line drawing on black into a beautiful illustrated top-down tourist-map style poster of ${t.label}. The road/track MUST follow exactly the shape of the white line in the attached image (same turns, same proportions, same position and size in the frame). Draw the track as a grey asphalt ribbon with a red-and-white kerb edge, a small chequered start marker where the line begins, and surround it with the real geography of the place: terrain, water, forests, buildings and well-known landmarks at their true relative positions. Warm hand-painted flat illustration style, soft colours. No text, no letters, no numbers, no labels, no watermark.` });
  }
  return jobs;
}

// 賽道材質與路邊樹木（3D 畫面用）
export function texJobs() {
  const flat = 'Photorealistic orthographic top-down texture photograph, camera pointing straight down, filling the whole square frame edge to edge, perfectly even flat overcast lighting with no shadows, no vignetting, no perspective, uniform density so it can be tiled seamlessly. No objects, no lines, no markings, no text, no watermark.';
  const tree = 'Photorealistic studio cut-out photograph of one single complete tree seen from the side at eye level, the whole tree from the base of the trunk to the top of the crown fully inside the frame and centered, on a completely flat, solid, uniform pure magenta background (#FF00FF), no ground, no grass, no shadow, no gradient, no text, no watermark.';
  const items = {
    asphalt: `Dry racing circuit asphalt, fine dense aggregate, medium-dark grey, about 2 metres square. ${flat}`,
    grass: `Short mown lawn grass as beside a race track, natural slightly uneven green with a few dry blades, about 2 metres square. ${flat}`,
    gravel: `Race track gravel trap: small rounded beige-tan pebbles, about 2 metres square. ${flat}`,
    concrete: `Weathered light grey concrete barrier surface with fine pores and faint stains, about 2 metres square. ${flat}`,
    tree_broad: `A mature broadleaf tree with a dense natural green crown. ${tree}`,
    tree_pine: `A tall Japanese cedar conifer with dense dark green foliage. ${tree}`,
    tree_palm: `A tall fan palm tree with a slender trunk. ${tree}`,
  };
  return Object.entries(items).map(([id, prompt]) => ({ kind: 'tex', id, aspect: '1:1', out: `tex/${id}`, prompt }));
}
