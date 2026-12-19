import type { ReactNode } from "react";

jest.mock("expo-router", () => {
  const React = require("react");
  return {
    // asChild: render the child as is, like the real Slot would (minus navigation).
    Link: ({ children }: { children: ReactNode }) => children,
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: () => {},
    Stack: { Screen: () => React.createElement(React.Fragment) },
  };
});
jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(async () => {}), impactAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}),
  NotificationFeedbackType: { Success: "success", Warning: "warning" }, ImpactFeedbackStyle: { Light: "light", Soft: "soft" },
}));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }));
jest.mock("expo-image", () => {
  const React = require("react");
  return { Image: (p: Record<string, unknown>) => React.createElement("Image", p) };
});
jest.mock("@expo/vector-icons", () => {
  const React = require("react");
  return { Feather: (p: Record<string, unknown>) => React.createElement("Icon", p) };
});
jest.mock("react-native-worklets", () => ({ scheduleOnRN: (fn: (...a: unknown[]) => void, ...a: unknown[]) => fn(...a), runOnJS: (fn: unknown) => fn }));
// A light stand-in for Reanimated: plain RN views, shared values as boxes, animations jump to their end value.
jest.mock("react-native-reanimated", () => {
  const RN = require("react-native");
  const builder = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "build" ? () => undefined : builder), apply: () => builder() });
  const id = <T,>(v: T) => v;
  const Animated = { View: RN.View, Text: RN.Text, Image: RN.Image, ScrollView: RN.ScrollView, FlatList: RN.FlatList };
  return {
    __esModule: true, default: Animated, ...Animated,
    useSharedValue: <T,>(v: T) => ({ value: v }), useAnimatedStyle: (f: () => object) => f(), useAnimatedScrollHandler: () => () => {},
    withTiming: id, withSpring: id, withDelay: (_d: number, v: unknown) => v, withRepeat: id, withSequence: (...a: unknown[]) => a[a.length - 1], cancelAnimation: () => {},
    interpolate: (v: number, i: number[], o: number[]) => o[0]! + ((o[o.length - 1]! - o[0]!) * Math.min(1, Math.max(0, (v - i[0]!) / (i[i.length - 1]! - i[0]!)))),
    interpolateColor: (_v: number, _i: number[], o: string[]) => o[1], Extrapolation: { CLAMP: "clamp" }, Easing: { bezier: () => (t: number) => t },
    FadeIn: builder(), FadeInDown: builder(), ReduceMotion: { System: "system" }, runOnJS: id,
  };
});
jest.mock("react-native-gesture-handler", () => {
  const React = require("react");
  const Pass = ({ children }: { children?: ReactNode }) => React.createElement(React.Fragment, null, children);
  return { GestureDetector: Pass, GestureHandlerRootView: Pass, usePanGesture: () => ({}), useTapGesture: () => ({}), useLongPressGesture: () => ({}) };
});
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { JPEG: "jpeg" } }));
