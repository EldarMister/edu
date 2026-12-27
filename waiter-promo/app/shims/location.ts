const granted = { status: 'granted', granted: true, canAskAgain: true }, here = { coords: { latitude: 41.2, longitude: 72.17, accuracy: 8, altitude: 540, heading: null, speed: 0 }, timestamp: Date.now(), mocked: false };
export const requestForegroundPermissionsAsync = async () => granted, getForegroundPermissionsAsync = async () => granted, hasServicesEnabledAsync = async () => true, enableNetworkProviderAsync = async () => undefined;
export const getCurrentPositionAsync = async () => here, getLastKnownPositionAsync = async () => here;
export const Accuracy = { Lowest: 1, Low: 2, Balanced: 3, High: 4, Highest: 5 };
