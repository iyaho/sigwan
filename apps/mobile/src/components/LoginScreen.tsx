import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { signIn, signUp } from '../account';
import { radius, sp, useTheme } from '../theme';
import { Chip, Field, Row } from './Sheet';

/**
 * 9.1 첫 화면 — 로그인하기 전에는 일정 화면을 보여 주지 않는다 (개인용, 9.2.1). 웹 LoginScreen과 같은 문구.
 * 한 번 로그인한 기기는 다시 묻지 않는다. 인터넷이 없어도 열린다.
 */
export function LoginScreen() {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    if (mode === 'up' && password !== password2) {
      setError('비밀번호가 서로 달라요');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'up') await signUp(username, password);
      else await signIn(username, password);
      // 성공하면 _layout이 일정 화면으로 바꾼다
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const input = [styles.input, { borderColor: th.borderStrong, color: th.text, backgroundColor: th.bg }];

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
      <Text style={[styles.h1, { color: th.text }]}>시관</Text>
      <Text style={{ color: th.textFaint, fontSize: 14, marginTop: -8 }}>할 일과 시간을 한 화면에</Text>
      <Row>
        <Chip label="로그인" on={mode === 'in'} onPress={() => setMode('in')} />
        <Chip label="회원가입" on={mode === 'up'} onPress={() => setMode('up')} />
      </Row>
      <Field label="아이디">
        <TextInput
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          placeholder="영문·숫자·_ 4~20자"
          placeholderTextColor={th.textFaint}
          style={input}
        />
      </Field>
      <Field label="비밀번호">
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
          placeholder="8자 이상"
          placeholderTextColor={th.textFaint}
          style={input}
        />
      </Field>
      {mode === 'up' && (
        <Field label="비밀번호 확인">
          <TextInput value={password2} onChangeText={setPassword2} secureTextEntry autoComplete="new-password" style={input} />
        </Field>
      )}
      {mode === 'up' && (
        <Text style={{ color: th.textFaint, fontSize: 12, lineHeight: 17 }}>
          이메일이나 이름은 받지 않아요. 그래서 비밀번호를 잊어버리면 찾을 방법이 없어요.
        </Text>
      )}
      {error && <Text style={{ color: '#e5484d', fontSize: 13 }}>{error}</Text>}
      <View>
        <Pressable
          onPress={submit}
          disabled={busy || !username || !password}
          style={[styles.submit, { backgroundColor: busy || !username || !password ? th.borderStrong : th.accent }]}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>
            {busy ? '잠시만요…' : mode === 'up' ? '가입하고 시작하기' : '로그인'}
          </Text>
        </Pressable>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: sp[5], gap: sp[4] },
  h1: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5 },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  submit: { borderRadius: radius.md, paddingVertical: sp[3], alignItems: 'center' },
});
