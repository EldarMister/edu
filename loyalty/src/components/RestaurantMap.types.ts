import type { Spot } from '@/lib/map';
import type { Lang } from '@/lib/strings';

export interface MapPlace extends Spot {
  logo: string | null;
  /** The colour and letter shown until the logo loads, or instead of it. */
  tile: { letter: string; back: string; front: string };
}

export interface MapProps {
  places: MapPlace[];
  selectedId: string | null;
  dark: boolean;
  lang: Lang;
  /** Height of what floats over the map at its top and bottom, in px. */
  top: number;
  bottom: number;
  onSelect: (id: string) => void;
  /** The streets have come: called once. */
  onDrawn: () => void;
}
