-- 시관 M2 마무리 — 서버를 깨워 두는 ping, 본인 계정 삭제 (명세 9.4)

-- ─────────────────────────────────────────────────────────────────────────────
-- ping — Supabase 무료 플랜은 일주일 동안 DB에 아무 요청이 없으면 프로젝트를 멈춘다(2026-12 실제로 멈췄다).
-- GitHub Actions(.github/workflows/keepalive.yml)가 매일 한 번 부른다. 데이터는 하나도 읽지 않는다
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.ping() returns timestamptz
language sql stable security invoker set search_path = '' as $$
  select now()
$$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- delete_my_account — 본인 계정을 지운다. 모든 테이블이 auth.users를 ON DELETE CASCADE로 물고 있어서
-- 할 일·블록·태그·시간표·설정·sync_state가 한 번에 같이 지워진다. 유예 없이 바로 (9.4 — 개인용이라 선택 기능)
--
-- security definer: auth.users는 클라이언트가 직접 지울 수 없다. 이 함수만 지운다.
-- 지우는 대상은 auth.uid() 하나뿐이다 — 인자를 받지 않으므로 남의 계정을 지정할 길이 없다.
-- 비밀번호 재확인은 클라이언트가 지우기 직전에 다시 로그인해서 한다 (화면 쪽)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
