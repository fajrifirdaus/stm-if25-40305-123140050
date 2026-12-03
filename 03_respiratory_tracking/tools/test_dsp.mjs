// Uji DSP dengan sinyal sintetis: node tools/test_dsp.mjs
import { processWindow } from '../js/dsp.js';
import { DEFAULTS } from '../js/config.js';
function rnd(){let s=0;for(let i=0;i<6;i++)s+=Math.random();return s-3;}
for (const bpm of [8,12,18,25,35]) {
  const ts=[],ys=[]; let t=0;
  while(t<30){ t+=1/30*(0.7+0.6*Math.random()); ts.push(t);
    ys.push(Math.sin(2*Math.PI*bpm/60*t)+0.06*t+0.4*rnd()+3);}
  for (const est of ['fft','peaks']) {
    const r=processWindow(ts,ys,{...DEFAULTS,estimator:est});
    console.log(String(bpm).padStart(3),est.padEnd(6),r.bpm.toFixed(2).padStart(6),'q=',r.quality.toFixed(2),'motion=',r.motion);
  }
}
