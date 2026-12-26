import { describe, expect, it } from 'vitest';
import { defaults } from './types';
import { preset, target, valid } from './dimensions';
import { gifInfo } from './gif';

describe('bounded batch resize', () => {
  it('contains both portrait and landscape without adding a background, skipping upscaling as requested', () => {
    const opts = {...defaults,mode:'fit' as const,width:'160',height:'100',upscale:false};
    expect(target([320,200],opts)).toEqual([160,100]);
    expect(target([200,320],opts)).toEqual([63,100]);
    expect(target([40,20],opts)).toEqual([40,20]);
  });
  it('preserves pixel axis, percent and explicit stretch choices and refuses oversized targets', () => {
    expect(target([200,320],{...defaults,mode:'height',height:'80'})).toEqual([50,80]);
    expect(target([320,200],{...defaults,mode:'percent',percent:'25'})).toEqual([80,50]);
    expect(target([320,200],{...defaults,mode:'exact',width:'70',height:'80'})).toEqual([70,80]);
    expect(()=>target([320,200],{...defaults,mode:'exact',width:'6000',height:'6000'})).toThrow('pixels');
    expect(valid({...defaults,width:'20.5'})).toBe(false);
  });
  it('rejects unknown modes, duplicate keys, extraneous parameters or non-integer values', () => {
    const prefix='#desk-resize-v1?';
    expect(preset(prefix+'up=0&mode=fit&width=120&height=100').options).toMatchObject({mode:'fit',upscale:false,width:'120',height:'100'});
    for (const q of ['mode=where&up=1&width=6','mode=width&up=1&height=42','mode=width&up=0&width=1&width=2',
      'mode=width&up=1&width=20.1','mode=fit&up=1&width=2&height=0','mode=exact&up=0&width=20&height=20']) {
      expect(preset(prefix+q).state).toBe('invalid');
    }
  });
  it('reads GIF screen dimensions and authentic frame boundaries; refuses truncation', () => {
    const data = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'),ch=>ch.charCodeAt(0));
    expect(gifInfo(data)).toEqual({before:[1,1],frames:1,loop:-1});
    expect(()=>gifInfo(data.slice(0,-1))).toThrow('invalid');
  });
});
