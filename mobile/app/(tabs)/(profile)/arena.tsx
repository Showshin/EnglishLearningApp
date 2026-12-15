import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, usePreventRemove } from 'expo-router';
import LearningWebScreen from '@/components/LearningWebScreen';
import NativeBattleScreen from '@/components/battle/NativeBattleScreen';
import { useAppDialog } from '@/contexts/app-dialog-context';
import { useAuth } from '@/contexts/auth-context';
import { registerArenaNavigation } from '@/services/arena-navigation';

export default function ArenaScreen() {
  const { showAppDialog } = useAppDialog();
  const { token } = useAuth();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(false);
  const [leaveRequest, setLeaveRequest] = useState(0);
  const afterLeave = useRef<(() => void) | null>(null);

  const confirmLeave = useCallback((proceed: () => void) => {
    if (!active || !token) return false;
    if (afterLeave.current) return true;
    showAppDialog({
      title: 'Rời trận đấu?',
      message: 'Bạn sẽ bỏ cuộc nếu rời trận đang diễn ra.',
      buttons: [
        { text: 'Ở lại', style: 'cancel' },
        { text: 'Rời trận', style: 'destructive', onPress: () => {
          afterLeave.current = proceed;
          setLeaveRequest((current) => current + 1);
        } },
      ],
    });
    return true;
  }, [active, showAppDialog, token]);

  const disablePrevention = usePreventRemove(Boolean(token) && focused && active, ({ repeat }) => {
    confirmLeave(() => { disablePrevention(); repeat(); });
  });

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => {
      setFocused(false);
      setActive(false);
    };
  }, []));

  useFocusEffect(useCallback(() => registerArenaNavigation(confirmLeave), [confirmLeave]));

  const finishLeaving = useCallback(() => {
    const proceed = afterLeave.current;
    afterLeave.current = null;
    if (!proceed) return;
    setActive(false);
    proceed();
  }, []);

  useEffect(() => {
    if (!afterLeave.current) return;
    const timer = setTimeout(finishLeaving, 1800);
    return () => clearTimeout(timer);
  }, [finishLeaving, leaveRequest]);

  if (!focused) return null;
  return (
    <LearningWebScreen
      mode="arena"
      fallback={<NativeBattleScreen />}
      arenaLeaveRequest={leaveRequest}
      onArenaActive={setActive}
      onArenaLeft={finishLeaving}
    />
  );
}
