import { StyleSheet, Text, View } from 'react-native';
import { radius, useTheme, useThemedStyles, type ThemeTokens } from '../theme';

interface Segment {
  type: 'text' | 'code';
  content: string;
  lang?: string;
}

/** 轻量 Markdown 渲染：保留换行与代码块，避免引入额外渲染依赖。 */
function parseSegments(input: string): Segment[] {
  const segments: Segment[] = [];
  const regex = /```([^\n`]*)\n?([\s\S]*?)```/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    if (match.index > cursor) {
      segments.push({ type: 'text', content: input.slice(cursor, match.index) });
    }
    segments.push({ type: 'code', lang: match[1]?.trim() || undefined, content: match[2] ?? '' });
    cursor = match.index + match[0].length;
  }
  if (cursor < input.length) segments.push({ type: 'text', content: input.slice(cursor) });
  return segments.length > 0 ? segments : [{ type: 'text', content: input }];
}

export function MarkdownText({ text, style }: { text: string; style?: object }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const segments = parseSegments(text);
  if (segments.length === 1 && segments[0]!.type === 'text') {
    return (
      <Text selectable style={[styles.text, style]}>
        {text}
      </Text>
    );
  }
  return (
    <View style={styles.root}>
      {segments.map((segment, index) =>
        segment.type === 'code' ? (
          <View key={index} style={styles.codeBlock}>
            {segment.lang ? <Text style={styles.codeLang}>{segment.lang}</Text> : null}
            <Text selectable style={styles.codeText}>
              {segment.content.replace(/\n$/, '')}
            </Text>
          </View>
        ) : (
          <Text key={index} selectable style={[styles.text, style]}>
            {segment.content}
          </Text>
        ),
      )}
    </View>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  root: { gap: 8 },
  text: { fontSize: fs(14), color: t.text.primary, lineHeight: fs(21) },
  codeBlock: {
    backgroundColor: t.code.background,
    borderRadius: radius.sm,
    padding: 10,
    gap: 4,
  },
  codeLang: { fontSize: fs(10), color: t.code.lang, textTransform: 'uppercase' },
  codeText: { fontSize: fs(12), color: t.code.text, lineHeight: fs(18), fontFamily: 'monospace' },
  });
}
