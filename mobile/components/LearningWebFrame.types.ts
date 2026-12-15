export interface LearningWebFrameProps {
  html: string;
  baseUrl: string;
  assetSet?: 'roadmap' | 'arena' | 'gara' | 'profile';
  refreshRequest: number;
  arenaLeaveRequest?: number;
  title?: string;
  onMessage: (data: string) => void;
  onError: () => void;
}
