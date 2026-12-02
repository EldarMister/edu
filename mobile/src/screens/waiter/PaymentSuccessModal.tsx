import React from 'react';
import { Modal, StyleSheet, View } from 'react-native';

/**
 * PWA PaymentModal success step: `.modal-backdrop flex items-center justify-center p-4` with the
 * card in the middle of the screen. The payment sheet steps aside meanwhile and comes back with
 * the receipt, the way the PWA swaps its modal for the receipt modal.
 *
 * The native fade drives the backdrop on show and hide; the card runs its own pop.
 */
export function PaymentSuccessModal({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent hardwareAccelerated
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      // The payment is saved; the card leaves by itself once the receipt is ready.
      onRequestClose={() => undefined}>
      <View style={styles.backdrop} accessibilityViewIsModal accessibilityLiveRegion="polite">
        {children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Children stretch to the padded width, so a `width: 100%; max-width: 300` card stays 300 wide.
  backdrop: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0, 0, 0, 0.4)' },
});
