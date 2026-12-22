import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import dark from '../../assets/map/dark.json';
import light from '../../assets/map/light.json';
import type { Lang } from './strings';

/** The look of the map, with the names of streets in the language of the app where the map knows them. */
export function mapStyle(isDark: boolean, lang: Lang): StyleSpecification {
  return JSON.parse(JSON.stringify(isDark ? dark : light).replace(/name:LANG/g, `name:${lang}`)) as StyleSpecification;
}
