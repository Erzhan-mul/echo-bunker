import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, loadSettings, saveSettings } from '../src/settings';

afterEach(() => vi.unstubAllGlobals());

describe('Настройки', () => {
  it('читает сохранения до появления яркости и ограничивает значения', () => {
    const getItem = vi.fn(() => '{"volume":0.35,"muted":true,"debug":true}');
    vi.stubGlobal('localStorage', { getItem });
    expect(loadSettings()).toMatchObject({ volume: .35, muted: true, exposure: 1, debug: false });
    getItem.mockReturnValue('{"exposure":-20,"volume":7,"sensitivity":"1"}');
    expect(loadSettings()).toMatchObject({ exposure: .6, volume: 1, sensitivity: 1 });
    getItem.mockReturnValue('{"exposure":3}');
    expect(loadSettings().exposure).toBe(1.8);
  });

  it('сохраняет яркость и сбрасывает отладку при новой загрузке', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    saveSettings({ ...defaultSettings(), exposure: 1.35, debug: true });
    expect(JSON.parse(setItem.mock.calls[0][1])).toMatchObject({ exposure: 1.35, debug: false });
  });

  it('не мешает запуску при повреждении или запрете хранилища', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{' });
    expect(loadSettings()).toEqual(defaultSettings());
    const denied = () => { throw new Error('SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied });
    expect(loadSettings()).toEqual(defaultSettings());
    expect(() => saveSettings(defaultSettings())).not.toThrow();
  });
});
