import { createContext, useContext, type RefObject } from 'react';

/** Opens the full-screen QR from anywhere: the button next to the tabs and the card on the home screen. */
export const QrContext = createContext<() => void>(() => {});
export const useOpenQr = () => useContext(QrContext);

/** Is it open now. Asked by what draws nothing, so it is not a state. */
export const CardOpen = createContext<RefObject<boolean>>({ current: false });
export const useCardOpen = () => useContext(CardOpen);
