import { describe, expect, it } from 'vitest';
import {
  dayDifference,
  resolveZonedTime,
  timeZoneOptions,
  zonedTime
} from './service';

describe('time zone conversion', () => {
  it('converts a Los Angeles afternoon to the next morning in Shanghai', () => {
    const instant = Date.parse('2026-12-09T01:30:00Z');
    expect(
      resolveZonedTime('2026-12-08', '17:30', 'America/Los_Angeles')
    ).toEqual({
      kind: 'valid',
      instants: [instant]
    });
    const target = zonedTime(instant, 'Asia/Shanghai');
    expect(target).toMatchObject({
      date: '2026-12-09',
      time: '09:30',
      offset: 'UTC+08:00'
    });
    expect(dayDifference('2026-12-08', target.date)).toBe(1);
    expect(dayDifference(target.date, '2026-12-08')).toBe(-1);
  });

  it('preserves fractional-hour offsets and two-day date differences', () => {
    expect(resolveZonedTime('2026-12-08', '09:00', 'Asia/Kolkata')).toEqual({
      kind: 'valid',
      instants: [Date.parse('2026-12-08T03:30:00Z')]
    });
    expect(
      zonedTime(Date.parse('2026-12-08T03:30:00Z'), 'Asia/Kathmandu').time
    ).toBe('09:15');
    const target = zonedTime(
      Date.parse('2026-12-09T11:30:00Z'),
      'Pacific/Kiritimati'
    );
    expect(dayDifference('2026-12-08', target.date)).toBe(2);
  });

  it('uses the selected date to resolve spring gaps and autumn folds', () => {
    expect(resolveZonedTime('2026-03-08', '02:30', 'America/New_York')).toEqual(
      { kind: 'missing' }
    );
    expect(resolveZonedTime('2026-11-01', '01:30', 'America/New_York')).toEqual(
      {
        kind: 'valid',
        instants: ['2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z'].map(
          Date.parse
        )
      }
    );
    expect(
      resolveZonedTime('2026-04-05', '01:45', 'Australia/Lord_Howe')
    ).toEqual({
      kind: 'valid',
      instants: ['2026-04-04T14:45:00Z', '2026-04-04T15:15:00Z'].map(Date.parse)
    });
    expect(resolveZonedTime('2011-12-30', '12:00', 'Pacific/Apia')).toEqual({
      kind: 'missing'
    });
  });

  it('does not silently normalize invalid dates or a 24:00 input', () => {
    expect(resolveZonedTime('2026-02-30', '10:00', 'UTC')).toEqual({
      kind: 'invalid'
    });
    expect(resolveZonedTime('2026-12-08', '24:00', 'UTC')).toEqual({
      kind: 'invalid'
    });
    expect(resolveZonedTime('', '', 'UTC')).toEqual({ kind: 'invalid' });
  });

  it('supports international city search without duplicate old zone identifiers', () => {
    const zones = timeZoneOptions('zh-CN', 'Asia/Calcutta');
    expect(zones.filter((zone) => zone.search.includes('kolkata'))).toEqual([
      {
        id: 'Asia/Kolkata',
        label: '加尔各答',
        search: '加尔各答 kolkata asia/kolkata'
      }
    ]);
    expect(zones.some((zone) => zone.id === 'UTC')).toBe(true);
  });
});
