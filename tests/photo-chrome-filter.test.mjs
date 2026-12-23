import test from 'node:test';
import assert from 'node:assert/strict';
import { isLogoOrChromePhoto } from '../lib/lazy-media.ts';

const chrome = [
  'https://baburchi.nu/image/cachewebp/no_image-50x50.webp',
  'https://baburchi.nu/image/sv.png',
  'https://panem.se/wp-content/themes/panem/img/uk.png',
  'https://perchs.dk/wp-content/plugins/sitepress-multilingual-cms/res/flags/da.png',
  'https://example.se/images/image-not-found.jpg',
  'https://example.se/uploads/dish-80x60.jpg',
  'https://ekstedt.nu/wp-content/themes/ekstedt/assets/images/close.png',
  'https://ekstedt.nu/wp-content/themes/ekstedt/assets/images/logo.png',
  'https://static.thatsup.website/289/40242/Bar-Nimes-logga.png?v=1723535479',
  'https://restauranglulu.se/wp-content/uploads/2023/12/Google-Play.svg',
  'https://bar-bro.se/wp-content/uploads/2023/01/uk-flag.svg',
  'https://www.kungcarl.se/assets/layout/flag-en.png',
  'https://impro.usercontent.one/media/vallonen.com/onewebmedia/v_loggo%20vit.png?etag=1',
  'https://www.cafe-rosteriet.se/images/blank.gif?crc=4208392903',
  'https://sperlingco.se/wp-content/uploads/2025/10/Sperling-hero.mp4',
];
const photos = [
  'https://example.se/uploads/dining-room-1024x683.jpg',
  'https://example.se/uploads/dish-150x150.jpg',
  'https://example.se/uploads/sverige-terrass.jpg',
  'https://ekstedt.nu/wp-content/uploads/2025/05/Havskräfta.webp',
  'https://storabageriet.com/cdn/shop/files/bun_jojo_1.gif?v=1716967976&width=2022',
  'https://sperlingco.se/wp-content/uploads/2026/10/SperlingCo_2025_Emil-Lif-7484.webp',
  'https://example.se/flagship-store-dining-room.jpg',
  'https://www.restauranghasselbacken.com/_next/image/?url=%2Ftemporary-home%2F03-flag.webp&w=3840&q=75',
  '/api/photo-upload/123.jpg',
  'data:image/jpeg;base64,AAAA',
];

test('logos, icons, buttons, flags, blank gifs and videos are not place photos', () => {
  for (const url of chrome) assert.equal(isLogoOrChromePhoto({ url }), true, url);
});

test('real photos, animated food gifs, uploads and data URLs stay', () => {
  for (const url of photos) assert.equal(isLogoOrChromePhoto({ url }), false, url);
});
