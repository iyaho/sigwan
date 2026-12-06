import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { deleteAccount } from '../account';
import { useStore } from '../store';
import { radius, sp, useTheme } from '../theme';
import { Field, Sheet } from './Sheet';

/** 9.4 계정 삭제 — 비밀번호를 다시 넣어야 지워진다. 웹 DeleteDialog와 같은 문구 */
export function DeleteAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const th = useTheme();
  const username = useStore((s) => s.account?.username ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      await deleteAccount(password);
      setPassword('');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="계정 삭제">
      <Text style={{ color: th.text, fontSize: 14, lineHeight: 20 }}>
        @{username} 계정과 서버에 저장된 할 일·일정·시간표·설정이 즉시 모두 삭제돼요. 되돌릴 수 없어요.{'\n'}
        이 폰의 데이터도 지워지고 첫 화면으로 돌아가요. 다른 기기는 1시간 안에 로그아웃되고, 그 기기에 있던
        데이터는 게스트 데이터로 남아요.
      </Text>
      <Field label="확인을 위해 비밀번호를 입력해 주세요">
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          style={[styles.input, { borderColor: th.borderStrong, color: th.text, backgroundColor: th.bg }]}
        />
      </Field>
      {error && <Text style={{ color: '#e5484d', fontSize: 13 }}>{error}</Text>}
      <View>
        <Pressable
          onPress={submit}
          disabled={busy || !password}
          style={[styles.submit, { backgroundColor: busy || !password ? th.borderStrong : '#e5484d' }]}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>
            {busy ? '지우는 중…' : '계정과 데이터 삭제'}
          </Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  submit: { borderRadius: radius.md, paddingVertical: sp[3], alignItems: 'center' },
});
