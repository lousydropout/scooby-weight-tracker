import { gold } from "./palette";
import { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { ArrowRight, ScanFace, PawPrint, Sparkles } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { client, testing } from "./device";
import { type Household, describe } from "./useHousehold";
import { Action, Tap, T } from "./ui";
import { useTheme } from "./theme";

export function Welcome({ home: h }: { home: Household }) {
  const { s, accent, red, muted } = useTheme();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [session, setSession] = useState("");
  const [sending, setSending] = useState(false);
  const busy = h.busy || sending;
  async function submit() {
    if (busy) return;
    h.setIssue("");
    setSending(true);
    try {
      if (!session) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
          throw new Error("Enter your invited email address.");
        setSession(await client.start(email));
      } else {
        const page = await client.verify(email, code, session);
        await h.login(page);
      }
    } catch (e) {
      h.setIssue(describe(e));
    } finally {
      setSending(false);
    }
  }
  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            gap: 19,
            padding: 26,
          }}
        >
          <View style={[s.center, { marginBottom: 10, gap: 14 }]}>
            <View
              style={[s.row, { alignSelf: "center", gap: 8, marginBottom: 16 }]}
            >
              <PawPrint color={accent} fill={accent} size={26} />
              <T face="heavy" size={28}>
                Scooby
              </T>
            </View>
            <View
              style={{
                width: 162,
                height: 162,
                borderRadius: 81,
                backgroundColor: gold,
              }}
            >
              <Image
                source={require("../assets/scooby.png")}
                style={{ width: 162, height: 162, borderRadius: 81 }}
              />
              <Sparkles
                color={accent}
                fill={gold}
                size={36}
                style={{ position: "absolute", right: -14, top: 1 }}
              />
            </View>
            <T size={34} face="heavy">
              {h.locked
                ? "Welcome back"
                : session
                  ? "Check your inbox"
                  : "Every pound counts"}
            </T>
            <T
              size={16}
              color={muted}
              style={{ textAlign: "center", lineHeight: 23 }}
            >
              {h.locked
                ? "Unlock your private family history."
                : session
                  ? "Enter the code we sent to\n" + email.trim()
                  : "Track your family’s weigh-ins, from two legs to four."}
            </T>
          </View>
          {h.locked ? (
            <Action
              title="Unlock Scooby"
              busy={busy}
              icon={ScanFace}
              on={h.unlock}
            />
          ) : (
            <>
              {session ? (
                <TextInput
                  key="code"
                  autoFocus
                  style={[
                    s.input,
                    { textAlign: "center", letterSpacing: 8, fontSize: 24 },
                  ]}
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  maxLength={8}
                  placeholder="Code"
                  placeholderTextColor={muted}
                  accessibilityLabel="Email code"
                  value={code}
                  onChangeText={setCode}
                />
              ) : (
                <TextInput
                  key="email"
                  accessibilityLabel="Email"
                  style={s.input}
                  autoComplete="email"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoCorrect={false}
                  placeholder="Email address"
                  placeholderTextColor={muted}
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={submit}
                  editable={!busy}
                />
              )}
              <Action
                title={session ? "Sign in" : "Email me a code"}
                busy={busy}
                icon={ArrowRight}
                on={submit}
                disabled={!!session && code.length < 6}
              />
              {session && (
                <Tap
                  disabled={busy}
                  on={() => {
                    setCode("");
                    setSession("");
                    h.setIssue("");
                  }}
                >
                  <T face="bold">Change email or request another code</T>
                </Tap>
              )}
            </>
          )}
          {h.issue ? <T color={red}>{h.issue}</T> : null}
          {__DEV__ && testing && (
            <T size={13} color={muted} style={{ textAlign: "center" }}>
              Local test account
            </T>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
