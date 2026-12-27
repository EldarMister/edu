import React from 'react';
import { useTerminalLock } from '@/store/terminalLock';
import { ThemeScope, TillDialogsContext, TillSurfaceContext, useThemeVariant } from './runtime';

/**
 * The colours of the wide cash desk (PWA features/waiter/pos/pos.css): black tiles in Poster's style, or the light
 * theme when «Функции → Тема» switched this device to it. The rest of the app keeps its own palette.
 *
 * White surfaces of the dark till are #FEFEFE: the themed primitives turn a pure white background into a dark card.
 */
export const posDark = {
  tile: '#333333', dark: '#1F1F1F', accent: '#2664D8', green: '#00CF6C', greenDark: '#0B3D20', red: '#CC1000',
  redDark: '#3D0A0C', muted: '#9B9B9B', bg: '#000000', ink: '#FFFFFF', inkFill: '#FEFEFE', inkOn: '#000000',
  soft: '#D6D6D6', meta: '#B4B4B4', off: '#6C6C6C', press: '#474747', panel: '#141414', display: '#1A1A1A',
  selectedNote: '#555555', hairline: 'rgba(255, 255, 255, 0.12)', dim: '#191919', dimInk: '#6F6F6F', dimMeta: '#5C5C5C',
  notice: '#2B240F', noticeInk: '#FAC668', link: '#8AB6FF', note: '#A99CF0', greenOff: '#14502F', greenOffInk: '#8FBFA3',
  saveOff: '#3F6B52', accentOff: '#173A7A', accentOffInk: '#9DB8E8', itemNew: '#FAC668', itemCooking: '#FF9F43',
  itemServed: '#B49CF5', itemRejected: '#FF6B5E', onColor: '#FFFFFF',
};
export type PosPalette = { [K in keyof typeof posDark]: string };
export const posLight: PosPalette = {
  tile: '#FFFFFF', dark: '#ECEFF3', accent: '#2664D8', green: '#00A857', greenDark: '#D3F3E2', red: '#CC1000',
  redDark: '#FDE0DE', muted: '#69717D', bg: '#D3D8DF', ink: '#14171C', inkFill: '#14171C', inkOn: '#FFFFFF',
  soft: '#3A4250', meta: '#5D6673', off: '#A9AFB8', press: '#E0E5EB', panel: '#F6F7F9', display: '#F6F7F9',
  selectedNote: '#C3C8D0', hairline: 'rgba(0, 0, 0, 0.12)', dim: '#E3E6EA', dimInk: '#99A0AA', dimMeta: '#A9AFB8',
  notice: '#FFF1CC', noticeInk: '#7A5200', link: '#2664D8', note: '#5B46C9', greenOff: '#A8DCC1', greenOffInk: '#F2FBF6',
  saveOff: '#9BCAB2', accentOff: '#A9C3F0', accentOffInk: '#FFFFFF', itemNew: '#9A6A00', itemCooking: '#C25E00',
  itemServed: '#6B3FC4', itemRejected: '#CC1000', onColor: '#FFFFFF',
};

/** Fills of the status tiles, both themes; the text on them is white. */
export const POS_STATUS_TONES = {
  green: '#00791F', red: '#A31409', orange: '#A85A00', blue: '#0A4FC4', purple: '#5D2A9C', pink: '#A81C66',
} as const;
/** The categories of the menu take these in turn. */
export const POS_DISH_TONES = ['#003AA5', '#00791F', '#A85A00', '#1D1F66', '#4A1158', '#17473C'] as const;

export const posLayout = { gap: 10, joined: 2, bar: 52, sections: 44, radius: 6 } as const;

const PosContext = React.createContext<PosPalette | null>(null);

/**
 * Everything of the wide terminal, its dialogs included: the till's palette and the matching app theme.
 * `active` false leaves the colours around it, for what stays mounted when the till is left; `office` — the back office
 * opened from the till: its colours, but the dialogs of the administration.
 */
export function PosTheme({ active = true, office = false, children }: { active?: boolean; office?: boolean; children: React.ReactNode }) {
  const light = useTerminalLock((state) => state.lightTheme);
  const around = useThemeVariant();
  const palette = active ? light ? posLight : posDark : null;
  return (
    <PosContext.Provider value={palette}>
      <TillSurfaceContext.Provider value={palette}>
        <TillDialogsContext.Provider value={active && !office}>
          <ThemeScope mode={active ? light ? 'light' : 'till' : around}>{children}</ThemeScope>
        </TillDialogsContext.Provider>
      </TillSurfaceContext.Provider>
    </PosContext.Provider>
  );
}

/** The till's palette, or null outside the wide terminal: a shared sheet draws tiles only there. */
export const usePosPalette = () => React.useContext(PosContext);

export function usePos(): PosPalette {
  return React.useContext(PosContext) ?? posDark;
}
