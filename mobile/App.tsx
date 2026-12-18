import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { Home } from "./src/Home";
import { Welcome } from "./src/Welcome";
import { useHousehold } from "./src/useHousehold";
import { Action, T } from "./src/ui";
import { mint, pine } from "./src/palette";
import { ThemeProvider, useTheme } from "./src/theme";

export default function App() {
  return (
    <ThemeProvider>
      <Tracker />
    </ThemeProvider>
  );
}
function Tracker() {
  const { s, scheme, accent } = useTheme();
  const [ready, error] = useFonts({
    regular: require("@expo-google-fonts/dm-sans/400Regular/DMSans_400Regular.ttf"),
    medium: require("@expo-google-fonts/dm-sans/500Medium/DMSans_500Medium.ttf"),
    bold: require("@expo-google-fonts/dm-sans/700Bold/DMSans_700Bold.ttf"),
    heavy: require("@expo-google-fonts/dm-sans/800ExtraBold/DMSans_800ExtraBold.ttf"),
  });
  const h = useHousehold();
  return (
    <SafeAreaProvider style={s.screen}>
      <StatusBar style={scheme === "dark" || h.covered ? "light" : "dark"} />
      {h.boot || (!ready && !error) ? (
        <View style={[s.screen, s.center]}>
          <ActivityIndicator color={accent} />
        </View>
      ) : h.page ? (
        <View
          style={{ flex: 1 }}
          accessibilityElementsHidden={h.locked}
          importantForAccessibility={h.locked ? "no-hide-descendants" : "auto"}
        >
          <Home key={h.page.profile} h={h} page={h.page} />
        </View>
      ) : h.state ? (
        <View style={[s.screen, s.center, { padding: 32, gap: 16 }]}>
          <T>{h.issue || "Loading family history…"}</T>
          <Action busy={h.busy} on={h.refresh} title="Retry" />
        </View>
      ) : !h.locked ? (
        <Welcome home={h} />
      ) : null}
      {h.locked && (
        <View style={StyleSheet.absoluteFill}>
          <Welcome home={h} />
        </View>
      )}
      {h.covered && (
        <View
          style={[StyleSheet.absoluteFill, s.center, { backgroundColor: pine }]}
        >
          <T size={34} face="heavy" color={mint}>
            Scooby
          </T>
        </View>
      )}
    </SafeAreaProvider>
  );
}
