import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initAccount } from '@/account';
import { LoginScreen } from '@/components/LoginScreen';
import { useStore } from '@/store';
import { useTheme } from '@/theme';

export default function RootLayout() {
  const th = useTheme();
  const ready = useStore((s) => s.ready);
  const error = useStore((s) => s.error);
  const load = useStore((s) => s.load);
  const account = useStore((s) => s.account);
  const authChecked = useStore((s) => s.authChecked);

  useEffect(() => {
    // 저장된 로그인부터 확인한다. 있으면 데이터를 읽고 동기화하고, 없으면 로그인 화면 (9.2.1)
    void initAccount();
  }, []);

  if (error) {
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 14, backgroundColor: th.bg }}>
        <Text style={{ color: '#e5484d', fontSize: 17, fontWeight: '700' }}>저장된 데이터를 열지 못했어요</Text>
        <Text selectable style={{ color: th.text, fontSize: 13, lineHeight: 19 }}>
          {error}
        </Text>
        <Text style={{ color: th.textFaint, fontSize: 12, lineHeight: 17 }}>
          앱을 업데이트한 직후라면 데이터 구조가 바뀌어서 생긴 문제일 수 있어요. 다시 시도해도 안 되면 앱을 지우고
          다시 설치해 주세요. 이 기기에만 있던 데이터는 사라지지만, 서버에 동기화된 데이터는 다시 로그인하면 돌아와요.
        </Text>
        <Pressable
          onPress={() => void load()}
          style={{ borderWidth: 1, borderColor: th.accent, borderRadius: 8, padding: 12, alignItems: 'center' }}
        >
          <Text style={{ color: th.accent, fontWeight: '700' }}>다시 시도</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (authChecked && !account) return <LoginScreen />;

  if (!authChecked || !ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: th.bg, gap: 12 }}>
        <ActivityIndicator color={th.accent} />
        <Text style={{ color: th.textFaint, fontSize: 12 }}>불러오는 중…</Text>
      </View>
    );
  }

  return (
    // GestureHandlerRootView가 없으면 제스처가 '조용히' 안 먹는다 — 에러도 안 난다
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: th.bg } }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
    </GestureHandlerRootView>
  );
}
