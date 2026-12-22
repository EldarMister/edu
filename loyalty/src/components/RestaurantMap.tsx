import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { nameLayers, namesOf, viewOf, viewOfAll, type Room } from '@/lib/map';
import { mapStyle } from '@/lib/map-style';
import { useColors, useStrings } from '@/settings';
import { fonts } from '@/theme';
import type { MapPlace, MapProps } from './RestaurantMap.types';
import { T } from './Text';

/** A chosen restaurant is not shown from farther than this. */
const NEAR = 13.5;

/** The map of the phone itself: drawn by its GPU, and streets once seen stay on the phone. */
export function RestaurantMap(props: MapProps) {
  const [size, setSize] = useState<Pick<Room, 'width' | 'height'>>();
  return (
    <View style={styles.fill} onLayout={(e) => setSize(e.nativeEvent.layout)}>
      {size ? <Town {...props} width={size.width} height={size.height} /> : null}
    </View>
  );
}

function Town({ places, selectedId, dark, lang, onSelect, onDrawn, width, height, top, bottom }: MapProps & Room) {
  const t = useStrings();
  const camera = useRef<CameraRef>(null);
  const [first] = useState(() => viewOfAll(places, { width, height, top, bottom }));
  const zoom = useRef(first.zoom);
  const look = useMemo(() => mapStyle(dark, lang), [dark, lang]);
  const names = useMemo(() => namesOf(places, selectedId), [places, selectedId]);
  const [nameLayer, logoLayer] = useMemo(() => nameLayers(dark), [dark]);

  // At first all of them are seen; then the map goes to the one that is chosen.
  const shown = useRef(selectedId);
  useEffect(() => {
    if (selectedId === shown.current) return;
    shown.current = selectedId;
    const place = places.find((p) => p.id === selectedId);
    if (place) camera.current?.easeTo({ ...viewOf(place, Math.max(zoom.current, NEAR), { width, height, top, bottom }), duration: 500 });
  }, [selectedId, places, width, height, top, bottom]);

  const drawn = useRef(false);
  const seen = useCallback(() => {
    if (drawn.current) return;
    drawn.current = true;
    onDrawn();
  }, [onDrawn]);

  return (
    <Map
      // The glass, the card and the screens sliding over it are drawn together with a texture; a surface lives on its own.
      androidView="texture"
      mapStyle={look}
      touchRotate={false}
      touchPitch={false}
      compass={false}
      logo={false}
      attribution={false}
      onRegionDidChange={(e) => { zoom.current = e.nativeEvent.zoom; }}
      onDidFinishRenderingMapFully={seen}
      accessibilityLabel={t.map}
      style={styles.fill}
    >
      <Camera ref={camera} initialViewState={first} />
      <GeoJSONSource id="places" data={names}>
        <Layer {...nameLayer} />
        <Layer {...logoLayer} />
      </GeoJSONSource>
      {places.map((place) => (
        <Marker
          key={place.id}
          id={place.id}
          lngLat={[place.lng, place.lat]}
          onPress={() => onSelect(place.id)}
          style={{ zIndex: place.id === selectedId ? 2 : 1 }}
        >
          <Logo place={place} on={place.id === selectedId} />
        </Marker>
      ))}
    </Map>
  );
}

function Logo({ place: { name, logo, tile }, on }: { place: MapPlace; on: boolean }) {
  const colors = useColors();
  const [ready, setReady] = useState(false);
  const size = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    size.value = withSpring(on ? 1 : 0, { damping: 13, stiffness: 260, mass: 0.7, reduceMotion: ReduceMotion.System });
  }, [on, size]);
  const grown = useAnimatedStyle(() => ({ transform: [{ scale: 1 + size.value * 0.25 }] }));
  const rim = on ? colors.text : colors.dark ? '#2F2F33' : '#FFFFFF';
  return (
    <View style={styles.pin} accessible accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: on }}>
      <Animated.View style={[styles.logo, { backgroundColor: tile.back, borderColor: rim }, grown]}>
        <T maxFontSizeMultiplier={1} color={tile.front} style={styles.letter}>{tile.letter}</T>
        {logo ? <Image source={{ uri: logo }} fadeDuration={0} onLoad={() => setReady(true)} style={[styles.image, ready ? null : styles.unseen]} /> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // The room around the logo is for its shadow and for growing: outside of it nothing of the pin is drawn.
  pin: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center' },
  logo: {
    width: 44, height: 44, borderRadius: 15, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    elevation: 3, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 5, shadowOffset: { width: 0, height: 2 },
  },
  letter: { ...fonts.medium, fontSize: 18, lineHeight: 22 },
  image: { ...StyleSheet.absoluteFill, backgroundColor: '#FFFFFF' },
  unseen: { opacity: 0 },
});
