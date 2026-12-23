import { Image, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { makeStyles } from '@/settings';

/** The photo a restaurant has put at the top of its page. It is darker at its upper edge: the clock and the battery stand on it. */
export function Cover({ uri, height, shade, onFail }: { uri: string; height: number; shade: number; onFail: () => void }) {
  const styles = useStyles();
  return (
    <View style={[styles.box, { height }]} aria-hidden>
      <Image source={{ uri }} resizeMode="cover" resizeMethod="resize" onError={onFail} style={StyleSheet.absoluteFill} />
      <Svg width="100%" height={shade}>
        <Defs>
          <LinearGradient id="cover" x1="0" x2="0" y1="0" y2="1">
            <Stop offset={0} stopColor="#000000" stopOpacity={0.5} />
            <Stop offset={1} stopColor="#000000" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={shade} fill="url(#cover)" />
      </Svg>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({ box: { overflow: 'hidden', backgroundColor: colors.card } }));
