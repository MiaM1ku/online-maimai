import type { LibrarySong } from './types';

export const BUILTIN_SONGS: LibrarySong[] = [
  {
    id: 'builtin-warmup',
    source: 'builtin',
    title: 'Neon Ring Warmup',
    artist: 'MaiTouch Practice Lab',
    bpm: 120,
    synthPreset: 0,
    levels: [
      { slot: 3, name: 'ADVANCED', level: '7' },
      { slot: 4, name: 'EXPERT', level: '10' },
    ],
    addedAt: 1,
    maidata: `&title=Neon Ring Warmup
&artist=MaiTouch Practice Lab
&wholebpm=120
&first=1.5
&des=Practice Lab
&lv_3=7
&lv_4=10
&inote_3=
(120){4}
1,2,3,4,
5,6,7,8,
1/8,2/7,3/6,4/5,
1h[4:2],,5h[4:2],,
C,B1,B4,B5,
A1,A4,A5,A8,
1-5[4:2],,,
8-4[4:2],,,
2^5[4:2],,,
7^4[4:2],,,
1/5,2/6,3/7,4/8,
1b,,5b,,
Ch[4:2]f,,,
1x/8x,2x/7x,3x/6x,4b/5b,
E
&inote_4=
(120){8}
1,,2,,3,,4,,
5,,6,,7,,8,,
1,2,3,4,5,6,7,8,
1/8,,2/7,,3/6,,4/5,,
1h[4:1],,5,,8h[4:1],,4,,
C,,B1/B8,,B3/B6,,Cf,,
1-4[4:1],,,,8-5[4:1],,,,
2^6[4:2],,,,7^3[4:2],,,,
1/5,2/6,3/7,4/8,5/1,6/2,7/3,8/4,
1b,,8b,,4b/5b,,,,
1w5[4:2],,,,
Ch[4:2]f,,,,
1x,8x,2x,7x,3x,6x,4b/5b,,
E`,
  },
  {
    id: 'builtin-slides',
    source: 'builtin',
    title: 'Starlight Slide Lab',
    artist: 'MaiTouch Practice Lab',
    bpm: 145,
    synthPreset: 1,
    levels: [
      { slot: 4, name: 'EXPERT', level: '11+' },
      { slot: 5, name: 'MASTER', level: '13' },
    ],
    addedAt: 2,
    maidata: `&title=Starlight Slide Lab
&artist=MaiTouch Practice Lab
&wholebpm=145
&first=1.5
&des=Slide Architect
&lv_4=11+
&lv_5=13
&inote_4=
(145){4}
1-5[4:2],,8-4[4:2],,
1^4[4:2],,8^5[4:2],,
1>5[4:2],,8<4[4:2],,
1v5[4:2],,8v4[4:2],,
1V35[4:2],,8V64[4:2],,
1p5[4:3],,,
8q4[4:3],,,
1s5[4:2],,8z4[4:2],,
1-5[4:2]*1-3[4:2],,,
8-4[4:2]*8-6[4:2],,,
1w5[4:2]b,,,
8w4[4:2]b,,,
1b/8b,Cf,2b/7b,Cf,
E
&inote_5=
(145){8}
1-4[4:1],,5,,8-5[4:1],,4,,
1^4[4:1],,6,7,8^5[4:1],,3,2,
1>6[4:2],,,,8<3[4:2],,,,
1V35[4:1],,7,8,8V64[4:1],,2,1,
1p4[4:2],,C,,8q5[4:2],,C,,
1pp5[4:2],,B2,B7,8qq4[4:2],,B7,B2,
1s5[4:1],,3,4,8z4[4:1],,6,5,
1-3-5[4:2],,,8,8-6-4[4:2],,,1,
1-5[4:1]*1-3[4:1],,7,8,8-4[4:1]*8-6[4:1],,2,1,
1b/8b,,2/7,3/6,4w8[4:2]b,,,,
Ch[4:2]f,,1x/8x,,2x/7x,,3b/6b,,
E`,
  },
  {
    id: 'builtin-breaks',
    source: 'builtin',
    title: '2600 Break Calibration',
    artist: 'Accuracy Dojo',
    bpm: 158,
    synthPreset: 2,
    levels: [
      { slot: 4, name: 'EXPERT', level: '12' },
      { slot: 5, name: 'MASTER', level: '13+' },
    ],
    addedAt: 3,
    maidata: `&title=2600 Break Calibration
&artist=Accuracy Dojo
&wholebpm=158
&first=1.5
&des=Timing Master
&lv_4=12
&lv_5=13+
&inote_4=
(158){4}
1b,2b,3b,4b,
5b,6b,7b,8b,
1b/8b,2,7,3b/6b,
4h[4:2]b,,5h[4:2]b,,
1x,2x,3x,4b,
8x,7x,6x,5b,
1b-5[4:2]b,,,
8b-4[4:2]b,,,
C,B1/B8,B2/B7,Cf,
1b/5b,2b/6b,3b/7b,4b/8b,
1w5[4:2]b,,,
E
&inote_5=
(158){8}
1b,,2,3,4b,,5,6,
7b,,8,1,2b/7b,,,,
1b,8,2,7,3b,6,4,5,
1h[4:1]b,,8b,,5h[4:1]b,,4b,,
1x/8x,2,7,3b/6b,4,5,1x/8x,2b/7b,
1b-4[4:1]b,,6,5,8b-5[4:1]b,,3,4,
E1,E3,E5,E7,D1/D5,D3/D7,Cf,,
1b,2b,3b,4b,5b,6b,7b,8b,
1w5[4:2]b,,8x,,4w8[4:2]b,,1x,,
1b/8b,,2b/7b,,3b/6b,,4b/5b,,
E`,
  },
  {
    id: 'builtin-rush',
    source: 'builtin',
    title: 'Chronosphere Rush',
    artist: 'Hyper Sync',
    bpm: 176,
    synthPreset: 3,
    levels: [
      { slot: 5, name: 'MASTER', level: '14' },
      { slot: 6, name: 'Re:MASTER', level: '14+' },
    ],
    addedAt: 4,
    maidata: `&title=Chronosphere Rush
&artist=Hyper Sync
&wholebpm=176
&first=1.5
&des=Hyper Sync
&lv_5=14
&lv_6=14+
&inote_5=
(176){8}
1,2,3,4,5,6,7,8,
1/5,2/6,3/7,4/8,1b/5b,,C,,
1,8,1,8,2,7,2,7,
3,6,3,6,4b/5b,,Cf,,
1h[4:1],,3,4,5h[4:1],,7,8,
1-5[4:1],,8,7,8-4[4:1],,1,2,
B1,B2,B3,B4,B5,B6,B7,B8,
Ch[4:2]f,,1x/8x,,2x/7x,,3x/6x,,
{16}
1,2,3,4,5,6,7,8,1,2,3,4,5,6,7,8,
{8}
1b/8b,,2^6[4:2],,,,7^3[4:2],,,,
1p5[4:2],,4,3,8q4[4:2],,5,6,
1w5[4:2]b,,Cf,,8w4[4:2]b,,Cf,,
{16}
1,8,2,7,3,6,4,5,1,8,2,7,3,6,4b/5b,,
E
&inote_6=
(176){16}
1,2,3,4,5,6,7,8,8,7,6,5,4,3,2,1,
1/8,,2,7,3/6,,4,5,1b/8b,,,,C,,Cf,,
1,5,2,6,3,7,4,8,5,1,6,2,7,3,8b/4b,,
{8}
1-4[4:1]*1-6[4:1],,7,8,8-5[4:1]*8-3[4:1],,2,1,
A1/A5,B2/B6,E3/E7,Cf,A8/A4,B7/B3,E6/E2,Cf,
1h[4:1]b,2,3,4h[4:1]b,5,6,7h[4:1]b,8,
1V35[4:1],,7,8,8V64[4:1],,2,1,
1s5[4:1]b,,3,4,8z4[4:1]b,,6,5,
{16}
1,2,1,2,8,7,8,7,3,4,3,4,6,5,6,5,
1b,8b,2b,7b,3b,6b,4b,5b,1x/8x,,,,Ch[4:2]f,,,,
{8}
1w5[4:2]b,,8x,,5w1[4:2]b,,4x,,
1b/8b,2b/7b,3b/6b,4b/5b,
E`,
  },
];
