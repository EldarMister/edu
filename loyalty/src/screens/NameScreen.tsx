import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCard, useNameNewcomer, useSetName, useSignOut, type CustomerName } from '@/api';
import { Icon } from '@/components/icons';
import { NameForm } from '@/components/NameForm';
import { LoadState } from '@/components/parts';
import { GlassButton } from '@/components/Press';
import { ScrollScreen } from '@/components/Screen';
import { FactBones } from '@/components/Skeleton';
import { T } from '@/components/Text';
import { Waves } from '@/components/Waves';
import { google } from '@/google';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useSettings, useStrings } from '@/settings';
import { fonts, layout } from '@/theme';

/** Right after the first sign-in: whose card this will be. What Google knows is filled in already. */
export function NameScreen({ navigation }: StackScreenProps<StackParams, 'Name'>) {
  const styles = useStyles();
  const t = useStrings();
  const insets = useSafeAreaInsets();
  const { mutate, isPending, isError } = useNameNewcomer();
  const signOut = useSignOut();
  const [known] = useState(() => google.name() ?? undefined);
  const leave = () => signOut.mutate(undefined, {
    onSuccess: () => navigation.reset({ index: 0, routes: [{ name: 'SignIn' }] }),
  });

  return (
    <View style={styles.screen}>
      {/* Lower than the button: small text over the water is hard to read. */}
      <Waves level={0.74} from={0.62} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.page, { paddingTop: insets.top + layout.headerTop, paddingBottom: insets.bottom + 24 }]}
      >
        <GlassButton radius={layout.headerHeight / 2} label={t.back} onPress={leave} style={styles.round}>
          <Icon name="back" size={22} weight={2} />
        </GlassButton>
        <View style={styles.head}>
          <T style={styles.title} accessibilityRole="header">{t.nameTitle}</T>
          <T soft>{t.nameHint}</T>
        </View>
        <NameForm
          glass
          start={known}
          action={t.next}
          busy={isPending}
          failed={isError}
          onSave={(name) => mutate(name, { onSuccess: (next) => navigation.reset({ index: 0, routes: [{ name: next }] }) })}
        />
      </ScrollView>
    </View>
  );
}

/** From the profile: the same two fields with the present name in them. */
export function EditNameScreen({ navigation, route }: StackScreenProps<StackParams, 'EditName'>) {
  const styles = useStyles();
  const { t, lang } = useSettings();
  const card = useCard();
  const { mutate, isPending, isError } = useSetName(lang);
  // The card shows a new name before the server has agreed to it, so what it was is remembered here.
  const [was, setWas] = useState<CustomerName>();
  useEffect(() => {
    if (card.data) setWas((known) => known ?? { firstName: card.data.firstName, lastName: card.data.lastName, birthday: card.data.birthday ?? undefined });
  }, [card.data]);
  // A keyboard that comes up while the screen is still sliding in makes it stutter.
  const [settled, setSettled] = useState(false);
  useEffect(() => navigation.addListener('transitionEnd', (e) => { if (!e.data.closing) setSettled(true); }), [navigation]);

  return (
    <View style={styles.screen}>
      <ScrollScreen
        tabs={false}
        header={
          <>
            <GlassButton radius={layout.headerHeight / 2} label={t.back} onPress={() => navigation.goBack()} style={styles.round}>
              <Icon name="back" size={22} weight={2} />
            </GlassButton>
            <T variant="title" accessibilityRole="header" style={styles.bar}>{t.fullName}</T>
            <View style={styles.round} />
          </>
        }
      >
        {was ? (
          <NameForm
            was={was}
            action={t.save}
            busy={isPending}
            failed={isError}
            focus={settled ? route.params.field : undefined}
            onSave={(name) => mutate(name, { onSuccess: () => navigation.goBack() })}
          />
        ) : <LoadState failed={card.isError} onRetry={() => void card.refetch()}><FactBones count={2} /></LoadState>}
      </ScrollScreen>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  page: { width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.margin, gap: 12 },
  round: { width: layout.headerHeight, height: layout.headerHeight },
  head: { marginTop: 40, marginBottom: 16, paddingHorizontal: 8, gap: 6 },
  title: { ...fonts.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  bar: { flex: 1, textAlign: 'center' },
}));
