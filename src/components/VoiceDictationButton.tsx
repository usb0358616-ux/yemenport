import React, { useState, useRef, useEffect } from 'react';
import { Mic, Square, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

interface VoiceDictationButtonProps {
  onTranscript: (text: string) => void;
  contextHint?: string;
  label?: string;
  size?: 'xs' | 'sm' | 'default';
  className?: string;
  disabled?: boolean;
}

/**
 * Reusable Arabic Voice Dictation button for officers.
 * Runs natively on browser Web Speech API (SpeechRecognition) with ZERO API key required.
 */
export const VoiceDictationButton: React.FC<VoiceDictationButtonProps> = ({
  onTranscript,
  label = 'إملاء صوتي',
  size = 'xs',
  className = '',
  disabled = false,
}) => {
  const { toast } = useToast();
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const speechRecRef = useRef<any>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimer();
      try {
        speechRecRef.current?.stop?.();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const handleToggleRecording = () => {
    if (recordingState === 'transcribing') return;

    if (recordingState === 'recording') {
      try {
        speechRecRef.current?.stop?.();
      } catch {
        // ignore
      }
      setRecordingState('idle');
      clearTimer();
      return;
    }

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      toast({
        title: 'الإملاء الصوتي غير مدعوم في هذا المتصفح',
        description: 'يرجى استخدام متصفح حديث يدعم SpeechRecognition أو الكتابة مباشرة.',
        variant: 'destructive',
      });
      setRecordingState('idle');
      return;
    }

    try {
      const rec = new SpeechRecognitionCtor();
      speechRecRef.current = rec;
      rec.lang = 'ar-YE';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onTranscript(transcript);
          toast({ title: 'تم الإملاء الصوتي (محلي)', description: 'تمت إضافة النص الصوتي إلى الحقل.' });
        }
      };

      rec.onerror = (ev: any) => {
        setRecordingState('idle');
        clearTimer();
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          toast({
            title: 'إذن الميكروفون مرفوض',
            description: 'يرجى السماح للمتصفح بالوصول إلى الميكروفون لاستخدام الإملاء الصوتي.',
            variant: 'destructive',
          });
        }
      };

      rec.onend = () => {
        setRecordingState('idle');
        clearTimer();
      };

      setRecordingState('recording');
      setElapsedSeconds(0);
      timerRef.current = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
      rec.start();
    } catch {
      setRecordingState('idle');
      clearTimer();
    }
  };

  const formattedTime = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(
    elapsedSeconds % 60
  ).padStart(2, '0')}`;

  return (
    <Button
      type="button"
      variant={recordingState === 'recording' ? 'destructive' : 'outline'}
      size={size === 'xs' ? 'sm' : size}
      disabled={disabled || recordingState === 'transcribing'}
      onClick={handleToggleRecording}
      className={`gap-1.5 font-medium ${size === 'xs' ? 'h-7 px-2.5 text-[11px]' : ''} ${className}`}
      title="إملاء صوتي مباشر بالعربية (بدون مفتاح)"
    >
      {recordingState === 'recording' ? (
        <>
          <Square className="h-3 w-3 fill-current animate-pulse" />
          <span>إيقاف ({formattedTime})</span>
        </>
      ) : recordingState === 'transcribing' ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>جاري التفريغ...</span>
        </>
      ) : (
        <>
          <Mic className="h-3.5 w-3.5 text-emerald-600" />
          <span>{label}</span>
        </>
      )}
    </Button>
  );
};
