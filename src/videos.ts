// Real, verified uploads from John's channel "Let's Learn Chinese" (@kuai4zi),
// checked against the public channel listing and YouTube oEmbed on Dec 23, 2026.
export interface VideoItem {
  id: string;
  title: string;
  subtitle: string;
  duration: string;
  group: string;
  groupZh: string;
  short?: boolean;
}

export const CHANNEL_URL = 'https://www.youtube.com/@kuai4zi';
export const SERIES_PLAYLIST_ID = 'PLLWplOd0Iggw';
export const SERIES_PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PLLWplOd0Iggw';

export const VIDEOS: VideoItem[] = [
  { id: 'guR6FtMpbHI', title: 'Greetings & polite words', subtitle: '你好 · 谢谢 · 再见 · Lesson 1', duration: '10:23', group: 'HSK 3.0 Level 1 series', groupZh: '系列课程' },
  { id: 'GY3y0gk1kR4', title: 'Who you are: 我是…', subtitle: '我 · 你 · 他 · 是 · Lesson 2', duration: '13:23', group: 'HSK 3.0 Level 1 series', groupZh: '系列课程' },
  { id: 'VWzbWDxVd3s', title: 'Names, language & meeting people', subtitle: '我叫… · Lesson 3', duration: '11:25', group: 'HSK 3.0 Level 1 series', groupZh: '系列课程' },
  { id: 'PMfHh14ZnVY', title: "Numbers you'll actually use", subtitle: '一二三 · 两 vs 二 · Lesson 4', duration: '11:56', group: 'HSK 3.0 Level 1 series', groupZh: '系列课程' },
  { id: 'MVkKKuMIoe0', title: '吗 vs 呢: yes-no or "what about"?', subtitle: 'Short · HSK 3.0 Level 1', duration: 'Short', group: 'Shorts & channel intro', groupZh: '短视频', short: true },
  { id: 'TZuyKWUeTFA', title: '你好，我是約翰！跟我一起學中文吧！', subtitle: 'Channel introduction', duration: '0:08', group: 'Shorts & channel intro', groupZh: '短视频' },
];

export const watchUrl = (v: VideoItem) => v.short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`;
export const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
