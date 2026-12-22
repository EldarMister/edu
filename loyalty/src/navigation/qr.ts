import { createContext, useContext } from 'react';

/** Opens the full-screen QR from anywhere: the button next to the tabs and the card on the home screen. */
export const QrContext = createContext<() => void>(() => {});
export const useOpenQr = () => useContext(QrContext);
