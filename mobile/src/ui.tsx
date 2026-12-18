import { useState, type ReactNode } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Image,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  PawPrint,
  X,
  type LucideIcon,
  CalendarDays,
  Clock3,
} from "lucide-react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { formatDay, formatTime } from "../../web/src/data.ts";

export const pine = "#103F36",
  mint = "#9EF2C8",
  gold = "#FFC46A",
  paper = "#F7F7F0",
  ink = "#163C35",
  muted = "#58736A",
  line = "#E2E9E1",
  red = "#A63436",
  white = "#FFFFFF";
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  spread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  center: { alignItems: "center", justifyContent: "center" },
  input: {
    backgroundColor: white,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: line,
    paddingHorizontal: 16,
    minHeight: 55,
    color: ink,
    fontSize: 17,
    fontFamily: "medium",
  },
  panel: { backgroundColor: white, borderRadius: 22, padding: 18, gap: 12 },
  divider: { height: 1, backgroundColor: line },
});
type LabelProps = {
  children: ReactNode;
  size?: number;
  color?: string;
  face?: "bold" | "heavy" | "regular" | "medium";
  style?: TextStyle;
  lines?: number;
};
export function T({
  children,
  size = 16,
  color = ink,
  face = "medium",
  style,
  lines,
}: LabelProps) {
  return (
    <Text
      numberOfLines={lines}
      style={[
        {
          color,
          fontSize: size,
          fontFamily: face,
          letterSpacing: size > 21 ? -size * 0.04 : 0,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
type TapProps = {
  children: ReactNode;
  on: () => void;
  label?: string;
  disabled?: boolean;
  style?: ViewStyle;
  selected?: boolean;
};
export function Tap({
  children,
  on,
  label,
  disabled,
  style,
  selected,
}: TapProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected }}
      disabled={disabled}
      onPress={on}
      style={({ pressed }) => [
        s.center,
        style,
        { opacity: disabled ? 0.45 : pressed ? 0.65 : 1 },
      ]}
    >
      {children}
    </Pressable>
  );
}
export function Action({
  title,
  on,
  icon: Icon,
  disabled,
  busy,
  secondary = false,
}: {
  title: string;
  on: () => void;
  icon?: LucideIcon;
  disabled?: boolean;
  busy?: boolean;
  secondary?: boolean;
}) {
  const color = secondary ? pine : white;
  return (
    <Tap
      on={on}
      disabled={disabled || busy}
      style={{
        ...s.row,
        minHeight: 55,
        paddingHorizontal: 16,
        borderRadius: 18,
        backgroundColor: secondary ? "#E6EEE6" : pine,
      }}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : Icon ? (
        <Icon size={20} color={color} />
      ) : null}
      <T face="bold" size={17} color={color}>
        {title}
      </T>
    </Tap>
  );
}
export function Round({
  icon: Icon,
  label,
  on,
  bg = white,
}: {
  icon: LucideIcon;
  label: string;
  on: () => void;
  bg?: string;
}) {
  return (
    <Tap
      label={label}
      on={on}
      style={{ height: 44, width: 44, borderRadius: 22, backgroundColor: bg }}
    >
      <Icon size={21} color={pine} />
    </Tap>
  );
}
export function Avatar({
  name,
  pet,
  size = 46,
}: {
  name: string;
  pet: boolean;
  size?: number;
}) {
  return (
    <View
      style={[
        s.center,
        {
          backgroundColor: pet ? gold : mint,
          borderRadius: size / 2,
          width: size,
          height: size,
          overflow: "hidden",
        },
      ]}
    >
      {pet ? (
        name === "Scooby" ? (
          <Image
            source={require("../assets/scooby.png")}
            style={{
              width: size * 1.14,
              height: size * 1.14,
              marginTop: -size * 0.1,
            }}
          />
        ) : (
          <PawPrint size={size * 0.56} color={pine} />
        )
      ) : (
        <T size={size * 0.52} face="heavy">
          {name.slice(0, 1).toUpperCase()}
        </T>
      )}
    </View>
  );
}
export function Segments({
  items,
  value,
  on,
  dark = false,
}: {
  items: string[];
  value: string;
  on: (v: string) => void;
  dark?: boolean;
}) {
  return (
    <View
      style={[
        s.row,
        {
          gap: 2,
          padding: 4,
          borderRadius: 16,
          backgroundColor: dark ? "#0B332D" : "#E5ECE4",
        },
      ]}
    >
      {items.map((v) => (
        <Tap
          key={v}
          on={() => on(v)}
          selected={v === value}
          style={{
            flex: 1,
            borderRadius: 13,
            minHeight: 36,
            paddingHorizontal: 3,
            backgroundColor:
              v === value ? (dark ? mint : white) : "transparent",
          }}
        >
          <T
            face="bold"
            color={v === value ? pine : dark ? "#BCDBCE" : muted}
            size={14}
          >
            {v}
          </T>
        </Tap>
      ))}
    </View>
  );
}
export function Sheet({
  title,
  close,
  children,
  masked = false,
  hidden = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  masked?: boolean;
  hidden?: boolean;
}) {
  const safe = useSafeAreaInsets();
  return (
    <Modal
      visible={!hidden}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: "#041F1B77",
          paddingTop: safe.top + 10,
        }}
      >
        <Pressable
          accessible={false}
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={{
            maxHeight: "100%",
            backgroundColor: paper,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            paddingTop: 18,
          }}
        >
          <View style={[s.spread, { marginHorizontal: 22, marginBottom: 12 }]}>
            <T face="heavy" size={26} style={{ flex: 1 }}>
              {title}
            </T>
            <Round icon={X} label="Close" on={close} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: 22,
              paddingBottom: 24 + safe.bottom,
              gap: 17,
            }}
          >
            {children}
          </ScrollView>
        </View>
        {masked && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: pine }]} />
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function When({
  value,
  on,
  timeOnly = false,
}: {
  value: Date;
  on: (v: Date) => void;
  timeOnly?: boolean;
}) {
  const [mode, setMode] = useState<"date" | "time">();
  const [draft, setDraft] = useState(value);
  return (
    <View style={{ gap: 8 }}>
      <View style={s.row}>
        {(timeOnly ? (["time"] as const) : (["date", "time"] as const)).map(
          (v) => (
            <Tap
              key={v}
              label={v === "date" ? "Change date" : "Change time"}
              on={() => {
                setDraft(value);
                setMode(v);
              }}
              style={{
                ...s.row,
                flex: v === "date" ? 1.35 : 1,
                paddingVertical: 15,
                backgroundColor: white,
                borderRadius: 16,
                gap: 6,
              }}
            >
              {v === "date" ? (
                <CalendarDays size={18} color={muted} />
              ) : (
                <Clock3 size={18} color={muted} />
              )}
              <T size={14} face="bold">
                {v === "date" ? formatDay(value) : formatTime(value)}
              </T>
            </Tap>
          ),
        )}
      </View>
      {mode && (
        <DateTimePicker
          value={draft}
          mode={mode}
          maximumDate={mode === "date" ? new Date() : undefined}
          display={Platform.OS === "ios" ? "spinner" : "default"}
          themeVariant="light"
          onDismiss={() => setMode(undefined)}
          onValueChange={(_, d) => {
            if (Platform.OS === "android") {
              setMode(undefined);
              on(d);
            } else setDraft(d);
          }}
        />
      )}
      {mode && Platform.OS === "ios" && (
        <Action
          title="Done"
          secondary
          on={() => {
            on(draft);
            setMode(undefined);
          }}
        />
      )}
    </View>
  );
}
