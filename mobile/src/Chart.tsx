import { pine, mint, gold, white } from "./palette";
import { useState } from "react";
import { View } from "react-native";
import {
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  Weight,
} from "lucide-react-native";
import Svg, {
  Path,
  Defs,
  LinearGradient,
  Stop,
  Line,
  Circle,
} from "react-native-svg";
import {
  trendData,
  weightText,
  formatDay,
  type Reading,
} from "../../web/src/data.ts";
import { plot } from "./model";
import { T, Segments } from "./ui";
import { useTheme } from "./theme";

const ranges = { "1M": 1, "3M": 3, "1Y": 12, All: 0 };
const soft = "#B7D4C8";
const short = (at: string) =>
  new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export function Chart({ rows }: { rows: Reading[] }) {
  const { s } = useTheme();
  const [span, setSpan] = useState("3M");
  const [width, setWidth] = useState(0);
  const [focus, setFocus] = useState("");
  const data = trendData(rows, ranges[span as keyof typeof ranges]);
  const height = 126;
  const dots = plot(data, Math.max(20, width), height);
  const pick = dots.find((p) => p.row.id === focus) ?? dots.at(-1);
  const current = pick?.row ?? rows[0];
  const change = pick ? Number(pick.row.weight) - Number(data[0].weight) : 0;
  const Arrow = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  const path = dots
    .map(({ x, y }, i) => (i === 0 ? "M" : "L") + x + " " + y)
    .join(" ");
  return (
    <View
      style={{ padding: 20, borderRadius: 28, backgroundColor: pine, gap: 12 }}
    >
      {current ? (
        <>
          <View>
            <View style={s.spread}>
              <T size={14} face="bold" color={soft}>
                {current.id === rows[0]?.id ? "Latest weight" : "Weight"}
              </T>
              <T color={soft} size={13}>
                {formatDay(new Date(current.at))}
              </T>
            </View>
            <View style={s.spread}>
              <View
                style={[
                  s.row,
                  { gap: 6, alignItems: "baseline", flexShrink: 1 },
                ]}
              >
                <T
                  color={white}
                  size={current.weight.length > 5 ? 39 : 52}
                  face="heavy"
                >
                  {weightText(Number(current.weight))}
                </T>
                <T color={soft} size={20} face="bold">
                  lb
                </T>
              </View>
              {dots.length > 1 && (
                <View
                  style={[
                    s.row,
                    {
                      backgroundColor: "#235649",
                      gap: 3,
                      paddingHorizontal: 9,
                      paddingVertical: 6,
                      borderRadius: 20,
                    },
                  ]}
                >
                  <Arrow color={mint} size={16} />
                  <T size={14} color={mint} face="bold">
                    {weightText(Math.abs(change))} lb
                  </T>
                </View>
              )}
            </View>
          </View>
          <View
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            style={{ gap: 5 }}
          >
            {pick && width > 0 ? (
              <View
                accessible
                accessibilityLabel={
                  "Trend from " +
                  short(data[0].at) +
                  " to " +
                  short(data[data.length - 1].at) +
                  ". Change " +
                  weightText(change) +
                  " pounds."
                }
                onStartShouldSetResponder={() => true}
                onResponderRelease={(e) => {
                  const x = e.nativeEvent.locationX;
                  const found = dots.reduce((best, d) =>
                    Math.abs(d.x - x) < Math.abs(best.x - x) ? d : best,
                  );
                  setFocus(found.row.id === focus ? "" : found.row.id);
                }}
              >
                <Svg pointerEvents="none" width={width} height={height}>
                  <Defs>
                    <LinearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={mint} stopOpacity={0.32} />
                      <Stop offset="1" stopColor={mint} stopOpacity={0} />
                    </LinearGradient>
                  </Defs>
                  {[10, height / 2, height - 10].map((y) => (
                    <Line
                      key={y}
                      x1="0"
                      x2={width}
                      y1={y}
                      y2={y}
                      stroke="#39665A"
                      strokeDasharray="4 5"
                    />
                  ))}
                  <Path
                    d={
                      path +
                      " L" +
                      dots[dots.length - 1].x +
                      " " +
                      height +
                      " L" +
                      dots[0].x +
                      " " +
                      height +
                      " Z"
                    }
                    fill="url(#area)"
                  />
                  <Path
                    d={path}
                    fill="none"
                    stroke={mint}
                    strokeWidth="3.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {dots.length < 26 &&
                    dots.map((p) => (
                      <Circle
                        key={p.row.id}
                        cx={p.x}
                        cy={p.y}
                        r={3.5}
                        fill={mint}
                        stroke={pine}
                        strokeWidth={1.5}
                      />
                    ))}
                  <Circle
                    cx={pick.x}
                    cy={pick.y}
                    r={8}
                    fill={gold}
                    fillOpacity={0.35}
                  />
                  <Circle
                    cx={pick.x}
                    cy={pick.y}
                    r={5.5}
                    fill={gold}
                    stroke={pine}
                    strokeWidth={2}
                  />
                </Svg>
              </View>
            ) : (
              <View style={[s.center, { height }]}>
                <T color={soft}>No entries in this range</T>
              </View>
            )}
            {dots.length > 0 && (
              <View style={[s.spread, dots.length === 1 && s.center]}>
                <T color={soft} size={12}>
                  {short(data[0].at)}
                </T>
                {dots.length > 1 && (
                  <T color={soft} size={12}>
                    {short(data[data.length - 1].at)}
                  </T>
                )}
              </View>
            )}
          </View>
          <Segments
            dark
            items={Object.keys(ranges)}
            value={span}
            on={(v) => {
              setSpan(v);
              setFocus("");
            }}
          />
        </>
      ) : (
        <View style={[s.center, { gap: 14, paddingVertical: 24 }]}>
          <Weight color={mint} size={38} />
          <T size={23} face="bold" color={white}>
            Ready for a weigh-in?
          </T>
          <T color={soft} style={{ textAlign: "center" }}>
            Tap + to record the first weight.
          </T>
        </View>
      )}
    </View>
  );
}
