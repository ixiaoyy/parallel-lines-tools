import { describe, expect, it } from 'vitest';
import { composite, edgeMask, stroke } from './mask';

describe('local cutout masks',()=>{
  it('removes connected edge color but keeps identical color inside the subject',()=>{
    const source=new Uint8ClampedArray(5*5*4);
    for(let y=0;y<5;y++)for(let x=0;x<5;x++){
      const black=x>=1&&x<=3&&y>=1&&y<=3&&!(x===2&&y===2);
      source.set(black?[0,0,0,255]:[255,255,255,255],4*(y*5+x));
    }
    const mask=edgeMask(source,5,5,[255,255,255],0);
    expect([...mask].filter(n=>n===0)).toHaveLength(16);
    expect(mask[12]).toBe(255);
  });
  it('uses color tolerance, recognizes transparent boundaries and leaves other regions',()=>{
    const source=new Uint8ClampedArray([227,227,227,255,30,20,20,255,0,0,0,0]);
    expect([...edgeMask(source,3,1,[240,240,240],15)]).toEqual([0,255,0]);
  });
  it('restores no more opacity than the input image, and keeps RGB',()=>{
    const source=new Uint8ClampedArray([40,50,60,154,10,20,30,0,90,80,70,255]);
    const edited=new Uint8ClampedArray(source.length);
    composite(source,edited,new Uint8ClampedArray([128,255,0]));
    expect([...edited]).toEqual([40,50,60,77,10,20,30,0,90,80,70,0]);
  });
  it('connects strokes across pointer positions, clips edges and supports restoration',()=>{
    const mask=new Uint8ClampedArray(14*8).fill(255);
    stroke(mask,14,8,0,3,13,3,1,0);
    expect([...mask.slice(42,56)].every(x=>x===0)).toBe(true);
    expect(mask[0]).toBe(255);
    stroke(mask,14,8,0,3,13,3,1,255);
    expect([...mask].every(x=>x===255)).toBe(true);
  });
});
