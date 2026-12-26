import { StageStatus } from '@prisma/client';
import { evaluateDailyCheckin } from '../lib/ai-client';
import { invalidateAuthUserCache } from '../middleware/auth.middleware';
import { RecurringErrorItem } from '../repositories/learner-profile.repository';
import { roadmapRepository } from '../repositories/roadmap.repository';
import { userRepository } from '../repositories/user.repository';
import { learnerProfileService } from './learner-profile.service';
import { streakService } from './streak.service';

export interface RoadmapAdjustmentInfo {
  action: 'created' | 'updated' | 'completed';
  title: string;
  targetScreen: string;
}

export interface PlacementQuestionItem {
  id: number;
  hskLevel: number;
  skill: 'vocab' | 'grammar' | 'reading';
  skillLabel: string;
  prompt: string;
  hanzi: string;
  pinyin?: string;
  options: string[];
  correctIndex: number;
  grammarKeyword: string;
  topicLabel: string;
  explain: string;
  deepLink: string;
}

const PLACEMENT_QUESTIONS: PlacementQuestionItem[] = [
  {
    id: 1,
    hskLevel: 1,
    skill: 'vocab',
    skillLabel: 'Từ vựng',
    prompt: 'Chọn từ thích hợp điền vào chỗ trống:',
    hanzi: '我想喝一杯___。',
    pinyin: 'Wǒ xiǎng hē yì bēi ___.',
    options: ['茶 (trà)', '书 (sách)', '车 (xe)', '桌子 (cái bàn)'],
    correctIndex: 0,
    grammarKeyword: '',
    topicLabel: 'Từ vựng cơ bản HSK 1 (động từ – danh từ)',
    explain: 'Động từ 喝 (uống) kết hợp với lượng từ 一杯 (một cốc) đi với 茶 (trà).',
    deepLink: '/vocab'
  },
  {
    id: 2,
    hskLevel: 1,
    skill: 'grammar',
    skillLabel: 'Ngữ pháp',
    prompt: 'Chọn câu có trật tự thời gian & địa điểm đúng trong tiếng Trung:',
    hanzi: 'Trật tự: Chủ ngữ + Thời gian + Địa điểm (在...) + Hành động',
    pinyin: 'Shíjiān + Dìdiǎn (zài...) + Dòngzuò',
    options: [
      '我在明天学校学习汉语。',
      '明天我在学校学习汉语。',
      '我学习汉语在学校明天。',
      '在学校明天学习我汉语。'
    ],
    correctIndex: 1,
    grammarKeyword: '在',
    topicLabel: 'Trật tự câu thời gian & giới từ 在',
    explain: 'Trong tiếng Trung, trạng ngữ thời gian (明天) và địa điểm (在学校) luôn đứng trước động từ (学习汉语).',
    deepLink: '/grammar?q=%E5%9C%A8'
  },
  {
    id: 3,
    hskLevel: 2,
    skill: 'vocab',
    skillLabel: 'Từ vựng',
    prompt: 'Chọn từ phù hợp nhất với ngữ cảnh sức khỏe:',
    hanzi: '昨天天气太冷了，我有点儿___，头很疼。',
    pinyin: 'Zuótiān tiānqì tài lěng le, wǒ yǒudiǎnr ___, tóu hěn téng.',
    options: ['高兴 (vui vẻ)', '介绍 (giới thiệu)', '感冒 (cảm cúm)', '准备 (chuẩn bị)'],
    correctIndex: 2,
    grammarKeyword: '',
    topicLabel: 'Từ vựng đời sống HSK 2',
    explain: 'Trời lạnh và đau đầu (头很疼) nên từ phù hợp là 感冒 (cảm cúm).',
    deepLink: '/vocab'
  },
  {
    id: 4,
    hskLevel: 2,
    skill: 'grammar',
    skillLabel: 'Ngữ pháp',
    prompt: 'Chọn câu chữ 把 (Bǎ) dạng phủ định đúng ngữ pháp:',
    hanzi: '“Tôi vẫn chưa làm xong bài tập.”',
    pinyin: 'Phủ định 没 / 还没 trong câu chữ 把',
    options: [
      '我把作业还没做完。',
      '我把作业没做完。',
      '我没做完把作业。',
      '我还没把作业做完。'
    ],
    correctIndex: 3,
    grammarKeyword: '把',
    topicLabel: 'Câu chữ 把 (Bǎ) & vị trí phó từ phủ định',
    explain: 'Phó từ phủ định 没 / 还没 và động từ năng nguyện luôn đặt TRƯỚC giới từ 把: 我还没把作业做完。',
    deepLink: '/grammar?q=%E6%8A%8A'
  },
  {
    id: 5,
    hskLevel: 3,
    skill: 'reading',
    skillLabel: 'Đọc hiểu',
    prompt: 'Đọc đoạn hội thoại sau và cho biết cuộc họp được dời sang khi nào:',
    hanzi: '女：小王，你不是说今天下午要开会吗？怎么还在看书？\n男：经理刚才发微信说，会议改到明天上午了。',
    options: ['Chiều hôm nay', 'Tối hôm nay', 'Sáng ngày mai', 'Chiều ngày mai'],
    correctIndex: 2,
    grammarKeyword: '',
    topicLabel: 'Đọc hiểu hội thoại HSK 3 không Pinyin',
    explain: 'Câu trả lời có cụm “会议改到明天上午了” (cuộc họp đã dời sang sáng ngày mai).',
    deepLink: '/skills?hsk=3&tab=reading'
  },
  {
    id: 6,
    hskLevel: 3,
    skill: 'grammar',
    skillLabel: 'Ngữ pháp',
    prompt: 'Chọn cặp liên từ phù hợp để hoàn thành câu phức nhượng bộ:',
    hanzi: '___天气不太好，___我们还是决定按计划去爬山。',
    options: [
      '因为……所以……',
      '虽然……但是……',
      '只要……就……',
      '不但……而且……'
    ],
    correctIndex: 1,
    grammarKeyword: '虽然',
    topicLabel: 'Câu phức liên từ 虽然……但是…… (HSK 3)',
    explain: 'Hai vế mang quan hệ đối lập (thời tiết không tốt ↔ vẫn quyết định đi leo núi) nên dùng 虽然……但是…… (Tuy… nhưng…).',
    deepLink: '/grammar?q=%E8%99%BD%E7%84%B6'
  },
  {
    id: 7,
    hskLevel: 4,
    skill: 'vocab',
    skillLabel: 'Từ vựng',
    prompt: 'Chọn từ HSK 4 thích hợp điền vào chỗ trống:',
    hanzi: '经过大家的共同努力，这个项目终于___完成了。',
    options: ['顺利 (thuận lợi)', '随便 (tùy tiện)', '稍微 (hơi, một chút)', '耐心 (kiên nhẫn)'],
    correctIndex: 0,
    grammarKeyword: '',
    topicLabel: 'Từ vựng học thuật & công việc HSK 4',
    explain: '顺利完成 (hoàn thành thuận lợi) là cụm kết hợp tự nhiên nhất với 经过共同努力 (trải qua nỗ lực chung).',
    deepLink: '/vocab'
  },
  {
    id: 8,
    hskLevel: 4,
    skill: 'reading',
    skillLabel: 'Đọc hiểu',
    prompt: 'Ý chính của đoạn văn ngắn sau là gì?',
    hanzi: '很多人认为学好一门外语全靠天赋，其实每天坚持二十分钟的刻意练习，比偶尔突击学习几个小时效果好得多。',
    options: [
      'Học ngoại ngữ thành công hoàn toàn phụ thuộc vào năng khiếu bẩm sinh',
      'Mỗi lần học ngoại ngữ bắt buộc phải học liên tục nhiều giờ liền',
      'Kiên trì luyện tập có chủ đích mỗi ngày hiệu quả hơn việc thỉnh thoảng học dồn',
      'Chỉ cần học 20 phút một tuần là đủ thành thạo ngoại ngữ'
    ],
    correctIndex: 2,
    grammarKeyword: '',
    topicLabel: 'Đọc hiểu đoạn văn nghị luận HSK 4–5',
    explain: 'Tác giả bác bỏ quan điểm “全靠天赋” và nhấn mạnh “每天坚持二十分钟的刻意练习” hiệu quả hơn hẳn “偶尔突击学习几个小时”.',
    deepLink: '/skills?hsk=4&tab=reading'
  }
];

export function resolveTargetLevel(currentLevel?: string | null): string {
  const s = (currentLevel || '').toLowerCase();
  if (s.includes('0') || s.includes('mới') || s.includes('beginner')) return 'HSK 1';
  if (s.includes('1')) return 'HSK 2';
  if (s.includes('2')) return 'HSK 3';
  if (s.includes('3')) return 'HSK 4';
  return 'HSK 5';
}

export function buildStarterRoadmap(userId: string, currentLevel: string) {
  const s = (currentLevel || '').toLowerCase();
  const isBeginner = s.includes('0') || s.includes('mới') || s.includes('beginner');
  const isHsk1 = !isBeginner && s.includes('1');
  const isHsk3 = s.includes('3');
  const isHsk4 = s.includes('4');
  const isHsk5 = s.includes('5');

  if (isBeginner) {
    return [
      { userId, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Làm chủ Pinyin & 4 Thanh điệu chuẩn', status: StageStatus.active, aiReason: 'Khởi động nền tảng phát âm cho người mới bắt đầu (HSK 0 → 1).', lessonsJson: ['Thanh mẫu & Vận mẫu', 'Phân biệt 4 thanh điệu', '20 chữ Hán tượng hình cơ bản'], targetScreen: '/vocab', ctaLabel: 'Học thẻ đầu tiên' },
      { userId, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Giao tiếp chào hỏi cơ bản cùng AI', status: StageStatus.upcoming, aiReason: 'Xây phản xạ chào hỏi và đặt câu ngắn tự nhiên.', lessonsJson: ['Mẫu câu hỏi tên, tuổi & quốc tịch', 'Đóng vai 3 phút với AI Gia sư'], targetScreen: '/ai-tutor', ctaLabel: 'Luyện nói với AI' },
      { userId, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Từ vựng Số đếm, Thời gian & Gia đình (HSK 1)', status: StageStatus.upcoming, aiReason: 'Tích lũy 300 từ vựng nền tảng HSK 3.0 Cấp 1.', lessonsJson: ['Flashcard 50 từ HSK 1 cốt lõi', 'Nghe hiểu chậm 0.75x'], targetScreen: '/vocab', ctaLabel: 'Xem từ vựng' },
      { userId, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Tập viết nét cơ bản & Thi thử HSK 1', status: StageStatus.upcoming, aiReason: 'Đánh giá tổng kết năng lực tháng đầu tiên.', lessonsJson: ['Tập viết nét chữ Hán ô 米字格', 'Đề thi thử mô phỏng HSK 1'], targetScreen: '/hsk', ctaLabel: 'Vào phòng thi' }
    ];
  }

  if (isHsk1) {
    return [
      { userId, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Củng cố 300 từ HSK 1 & Mở rộng sang HSK 2', status: StageStatus.active, aiReason: 'Bạn đã có nền tảng HSK 1 — ưu tiên tăng tốc độ nhận mặt chữ không cần Pinyin.', lessonsJson: ['Ôn Flashcard HSK 1 đạt ≥85%', 'Học 60 từ mới HSK 2'], targetScreen: '/vocab', ctaLabel: 'Ôn từ vựng' },
      { userId, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Ngữ pháp nền tảng: 在, 了, 会 & Trật tự câu', status: StageStatus.upcoming, aiReason: 'Xây khung câu chuẩn để nói và viết mạch lạc trước khi lên câu chữ 把.', lessonsJson: ['Trạng ngữ thời gian – địa điểm', 'Mini-Quiz trợ từ 了 & động từ năng nguyện'], targetScreen: '/grammar', ctaLabel: 'Học ngữ pháp' },
      { userId, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Luyện Nghe 0.8x, Đọc hội thoại & Tập viết 100 chữ', status: StageStatus.upcoming, aiReason: 'Rèn kỹ năng nghe hiểu hội thoại ngắn và viết tay chữ Hán bắt buộc HSK 2.', lessonsJson: ['Nghe hiểu HSK 1–2 theo từng câu', 'Tập viết 100 chữ HSK 2 ô 米字格'], targetScreen: '/skills?hsk=2&tab=listening', ctaLabel: 'Luyện kỹ năng' },
      { userId, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Thi thử mô phỏng HSK 1–2 tổng hợp', status: StageStatus.upcoming, aiReason: 'Kiểm tra mức độ sẵn sàng lên trình độ HSK 2 (mục tiêu ≥240/300).', lessonsJson: ['Đề thi thử mô phỏng HSK 2', 'AI phân tích câu sai theo kỹ năng'], targetScreen: '/hsk', ctaLabel: 'Thi thử HSK' }
    ];
  }

  if (isHsk3) {
    return [
      { userId, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Củng cố 1.000 từ HSK 3 & Từ gần nghĩa', status: StageStatus.active, aiReason: 'Rà soát vốn từ trọng tâm HSK 3 và chuẩn bị bước đệm HSK 4.', lessonsJson: ['Phân biệt cặp từ gần nghĩa HSK 3', 'Flashcard 100 từ trọng tâm'], targetScreen: '/vocab', ctaLabel: 'Ôn từ vựng HSK 3' },
      { userId, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Câu phức học thuật (不仅...而且 / 虽然...但是)', status: StageStatus.upcoming, aiReason: 'Nâng cấp cấu trúc diễn đạt câu dài, có lập luận.', lessonsJson: ['Ngữ pháp cặp liên từ HSK 3', 'Viết đoạn 80–120 chữ AI chấm'], targetScreen: '/grammar', ctaLabel: 'Học ngữ pháp' },
      { userId, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Nghe 1.0x, Đọc không Pinyin & Luyện Nói HSK 3.0', status: StageStatus.upcoming, aiReason: 'Chuẩn bị phần Thi Nói bắt buộc và tăng tốc độ xử lý thông tin HSK 3–4.', lessonsJson: ['Luyện Nói thu âm AI chấm', 'Đọc hiểu đoạn văn không Pinyin'], targetScreen: '/skills?hsk=3&tab=speaking', ctaLabel: 'Luyện kỹ năng' },
      { userId, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Chinh phục đề thi thử mô phỏng HSK 3', status: StageStatus.upcoming, aiReason: 'Mục tiêu đạt ≥260/300 điểm đầy đủ 4 kỹ năng.', lessonsJson: ['Đề thi mô phỏng HSK 3.0 Cấp 3', 'AI tổng hợp điểm yếu còn tồn đọng'], targetScreen: '/hsk', ctaLabel: 'Thi thử HSK 3' }
    ];
  }

  if (isHsk4) {
    return [
      { userId, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Mở rộng 2.000 từ HSK 4 & Cụm từ cố định', status: StageStatus.active, aiReason: 'Tăng vốn từ học thuật – công việc để đọc hiểu mạch lạc văn bản dài.', lessonsJson: ['Flashcard từ vựng HSK 4 chọn lọc', 'Tra & ghi nhớ cụm kết hợp (搭配)'], targetScreen: '/vocab', ctaLabel: 'Học từ HSK 4' },
      { userId, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Cấu trúc câu bị động 被, điều kiện & liên kết đoạn', status: StageStatus.upcoming, aiReason: 'Hoàn thiện ngữ pháp trung cao cấp tránh lỗi dùng nhầm liên từ.', lessonsJson: ['Câu chữ 被, 只要...就, 即使...也', 'Hoàn thành Mini-Quiz ngữ pháp HSK 4'], targetScreen: '/grammar', ctaLabel: 'Ôn ngữ pháp' },
      { userId, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Đọc hiểu đoạn dài & Viết đoạn ≥100 chữ AI chấm', status: StageStatus.upcoming, aiReason: 'Rèn kỹ năng tóm tắt ý chính và diễn đạt quan điểm cá nhân chuẩn tự nhiên.', lessonsJson: ['Đọc hiểu HSK 4 tốc độ cao', 'Nộp 2 bài viết đoạn ngắn để AI sửa chi tiết'], targetScreen: '/skills?hsk=4&tab=writing', ctaLabel: 'Luyện Đọc & Viết' },
      { userId, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Thi thử HSK 4 (4 kỹ năng) & Bước đệm HSK 5', status: StageStatus.upcoming, aiReason: 'Mục tiêu đạt ≥250/300 điểm để tự tin chuyển sang HSK 5.', lessonsJson: ['Đề thi thử mô phỏng HSK 4', 'Luyện Nói trình bày quan điểm cùng AI'], targetScreen: '/hsk', ctaLabel: 'Vào phòng thi' }
    ];
  }

  if (isHsk5) {
    return [
      { userId, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Hệ thống 3.600 từ HSK 5 & Thành ngữ (成语)', status: StageStatus.active, aiReason: 'Củng cố vốn từ cao cấp và phân biệt sắc thái nghĩa trong văn viết báo chí.', lessonsJson: ['Ôn từ vựng HSK 5 chuyên sâu', 'Tra cứu & ứng dụng 20 thành ngữ thông dụng'], targetScreen: '/vocab', ctaLabel: 'Ôn từ HSK 5' },
      { userId, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Ngữ pháp cao cấp & Văn phong viết nghị luận', status: StageStatus.upcoming, aiReason: 'Nâng độ tự nhiên (naturalness) và tính học thuật khi viết và nói.', lessonsJson: ['Cấu trúc văn viết (与其...不如, 综上所述)', 'Hoàn thành Mini-Quiz ngữ pháp HSK 5'], targetScreen: '/grammar', ctaLabel: 'Học ngữ pháp' },
      { userId, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Luyện Nói phản biện & Viết luận dài AI chấm', status: StageStatus.upcoming, aiReason: 'Tối ưu độ lưu loát, lập luận chặt chẽ cho phần Nói & Viết HSK 5.', lessonsJson: ['Luyện Nói phản biện HSK 5', 'Viết bài luận ≥150 chữ nhận góp ý chuyên sâu từ AI'], targetScreen: '/skills?hsk=5&tab=writing', ctaLabel: 'Luyện Viết & Nói' },
      { userId, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Chinh phục đề thi thử mô phỏng HSK 5 chuẩn 3.0', status: StageStatus.upcoming, aiReason: 'Kiểm định năng lực thực chiến ở cấp độ cao cấp.', lessonsJson: ['Hoàn thành đề thi thử HSK 5 đầy đủ', 'Rà soát lỗi tinh vi cùng Gia sư AI'], targetScreen: '/hsk', ctaLabel: 'Thi thử HSK 5' }
    ];
  }

  return [
    { userId, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Củng cố từ vựng Đời sống & Trường học (HSK 2)', status: StageStatus.active, aiReason: 'Khởi tạo lộ trình chuẩn cho trình độ HSK 2 → 3.', lessonsJson: ['Từ vựng Trường học & Đời sống (500 từ)', 'Trợ từ 了 & câu so sánh 比'], targetScreen: '/vocab', ctaLabel: 'Học từ vựng' },
    { userId, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Làm chủ Câu chữ 把 (Bǎ) & Phân biệt 了/过', status: StageStatus.upcoming, aiReason: 'Điểm ngữ pháp dễ nhầm nhất khi chuyển tiếp lên HSK 3.', lessonsJson: ['Bài học Câu chữ 把', 'Mini-Quiz thực hành'], targetScreen: '/grammar', ctaLabel: 'Học ngữ pháp' },
    { userId, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Luyện Nghe – Nói – Đọc – Viết (Gõ & Vẽ tay)', status: StageStatus.upcoming, aiReason: 'Phát triển đồng đều 4 kỹ năng trước khi thi thử.', lessonsJson: ['Nghe 1.0x có transcript', 'Viết đoạn 3–5 câu AI chấm'], targetScreen: '/skills?hsk=2&tab=listening', ctaLabel: 'Luyện kỹ năng' },
    { userId, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Thi thử HSK Cấp 2 tổng hợp', status: StageStatus.upcoming, aiReason: 'Đánh giá mức độ sẵn sàng lên HSK 3.', lessonsJson: ['Đề thi chuẩn HSK 2', 'AI gợi ý bước tiếp theo'], targetScreen: '/hsk', ctaLabel: 'Vào phòng thi' }
  ];
}

const DAILY_PROMPTS_BY_LEVEL = {
  beginner: {
    topic: 'Chào hỏi & Sở thích',
    aiPromptHanzi: '你好！你叫什么名字？你喜欢学习中文吗？',
    aiPromptPinyin: 'Nǐ hǎo! Nǐ jiào shénme míngzi? Nǐ xǐhuan xuéxí Zhōngwén ma?',
    aiPromptVi: 'Chào bạn! Bạn tên là gì? Bạn có thích học tiếng Trung không?',
    sampleWeak: '你好！我名字是明英。我很喜欢中文学习。',
    sampleGood: '你好！我叫明英，我非常喜欢学习中文。'
  },
  hsk2: {
    topic: 'Kế hoạch cuối tuần',
    aiPromptHanzi: '这个周末你打算做什么？你把作业做完了吗？',
    aiPromptPinyin: 'Zhège zhōumò nǐ dǎsuàn zuò shénme? Nǐ bǎ zuòyè zuò wán le ma?',
    aiPromptVi: 'Cuối tuần này bạn dự định làm gì? Bạn đã làm xong bài tập chưa?',
    sampleWeak: '这个周末我去图书馆。我把作业没做完。',
    sampleGood: '这个周末我打算去图书馆复习汉语，我已经把作业做完了。'
  },
  hsk3: {
    topic: 'Quan điểm học tập cùng AI',
    aiPromptHanzi: '你觉得用AI学习汉语有什么优点和缺点？',
    aiPromptPinyin: 'Nǐ juéde yòng AI xuéxí Hànyǔ yǒu shénme yōudiǎn hé quēdiǎn?',
    aiPromptVi: 'Bạn thấy việc dùng AI học tiếng Trung có ưu điểm và nhược điểm gì?',
    sampleWeak: '用AI学习很快，也很方便。但是有时候不太明白。',
    sampleGood: '虽然用AI学习汉语不仅方便而且非常高效，但是我们还是需要每天坚持练习听力。'
  }
};

function getPromptForLevel(currentLevel: string) {
  if (currentLevel.includes('0') || currentLevel.toLowerCase().includes('mới') || currentLevel.includes('1')) {
    return DAILY_PROMPTS_BY_LEVEL.beginner;
  }
  if (currentLevel.includes('3') || currentLevel.includes('4')) {
    return DAILY_PROMPTS_BY_LEVEL.hsk3;
  }
  return DAILY_PROMPTS_BY_LEVEL.hsk2;
}

export const roadmapService = {
  async getUserRoadmap(userId: string) {
    const [user, stages, logs, aiProfile] = await Promise.all([
      userRepository.findSafeById(userId),
      roadmapRepository.getStages(userId),
      roadmapRepository.getLogs(userId),
      learnerProfileService.getOrCreateProfile(userId)
    ]);

    const fallbackPrompt = getPromptForLevel(user?.currentLevel || 'HSK 2');
    const todayPrompt = aiProfile.nextCheckinPromptJson || {
      ...fallbackPrompt,
      targetWeakness: aiProfile.recurringErrorsJson[0]?.topic || '',
      isAiGenerated: false
    };
    return { user, todayPrompt, stages, logs, aiProfile };
  },

  getComparisonPresets() {
    return {
      beginner: {
        id: 'beginner',
        badge: 'Người mới bắt đầu',
        learnerName: 'Trần Minh Anh',
        currentLevel: 'Mới bắt đầu (HSK 0)',
        targetLevel: 'HSK 1',
        streakDays: 5,
        progressPct: 35,
        vocabCount: '90 / 300 từ',
        aiSummary: 'Qua 5 ngày giao tiếp cùng AI, bạn nhận diện mặt chữ tốt nhưng còn nhầm thanh điệu 2 & 3 và cặp âm zh/ch/sh.',
        focusTags: ['Thanh điệu 2 & 3', 'Âm zh / ch / sh', '300 từ HSK 3.0 Cấp 1'],
        dailyPrompt: DAILY_PROMPTS_BY_LEVEL.beginner,
        stages: [
          { weekLabel: 'Tuần 1', title: 'Làm chủ Pinyin & 4 Thanh điệu chuẩn', status: 'done', aiReason: 'Hoàn thành tốt 3 buổi phát âm đầu.', lessons: ['Thanh mẫu & Vận mẫu', 'Phân biệt thanh 2 & 3'], targetScreen: '/vocab', ctaLabel: 'Ôn thẻ cơ bản' },
          { weekLabel: 'Tuần 2', title: 'Khắc phục cặp âm zh/ch/sh & Chào hỏi', status: 'active', aiReason: 'AI phát hiện hay nhầm "是 (shì)" thành "sì" ở Ngày 4.', lessons: ['Nghe phân biệt zh/ch/sh', 'Đóng vai 3 phút với AI'], targetScreen: '/ai-tutor', ctaLabel: 'Vào nói chuyện' },
          { weekLabel: 'Tuần 3', title: 'Từ vựng Số đếm, Thời gian & Gia đình', status: 'upcoming', aiReason: 'Chuẩn bị vốn 300 từ nền tảng HSK 3.0 Cấp 1.', lessons: ['50 từ HSK 3.0 Cấp 1', 'Nghe hiểu 0.75x'], targetScreen: '/vocab', ctaLabel: 'Xem từ vựng' },
          { weekLabel: 'Tuần 4', title: 'Nhận diện 246 chữ Hán & Thi thử HSK 3.0 Cấp 1', status: 'upcoming', aiReason: 'Đánh giá tổng hợp sau 1 tháng (đề mô phỏng 40 câu Nghe–Đọc).', lessons: ['246 chữ nhận diện HSK 1', 'Đề thi thử mô phỏng HSK 3.0 Cấp 1 (40 câu)'], targetScreen: '/hsk', ctaLabel: 'Xem đề HSK 1' }
        ]
      },
      hsk2: {
        id: 'hsk2',
        badge: 'Trình độ HSK 2',
        learnerName: 'Nguyễn Văn Nam',
        currentLevel: 'HSK 2',
        targetLevel: 'HSK 3',
        streakDays: 12,
        progressPct: 78,
        vocabCount: '260 / 500 từ',
        aiSummary: 'Qua 12 ngày giao tiếp AI, bạn đọc hiểu tốt (88%) nhưng hay đặt sai vị trí "没" trong câu chữ 把 và nhầm 了 / 过.',
        focusTags: ['Câu chữ 把 (Bǎ)', '100 chữ viết tay HSK 2', '500 từ HSK 3.0'],
        dailyPrompt: DAILY_PROMPTS_BY_LEVEL.hsk2,
        stages: [
          { weekLabel: 'Tuần 1', title: 'Củng cố từ vựng Trường học & Đời sống', status: 'done', aiReason: 'Đạt >85% Flashcard HSK 3.0 Cấp 2.', lessons: ['60 từ HSK 3.0 Cấp 2', 'Mini-Quiz câu so sánh 比'], targetScreen: '/vocab', ctaLabel: 'Xem lại thẻ' },
          { weekLabel: 'Tuần 2', title: 'Khắc phục lỗi Câu chữ 把 & 了 / 过', status: 'active', aiReason: '2 lần đặt sai "没" sau "把" ở hội thoại Ngày 11–12.', lessons: ['Ngữ pháp Câu chữ 把', 'Viết đoạn 3–5 câu AI chấm'], targetScreen: '/grammar', ctaLabel: 'Học Câu chữ 把' },
          { weekLabel: 'Tuần 3', title: 'Tăng tốc Nghe hiểu & Đọc đoạn HSK 3', status: 'upcoming', aiReason: 'Kéo kỹ năng Nghe từ 65% lên 80%.', lessons: ['Nghe tốc độ 1.0x', 'Đọc hiểu tra từ nhanh'], targetScreen: '/skills', ctaLabel: 'Luyện kỹ năng' },
          { weekLabel: 'Tuần 4', title: 'Thi thử HSK 3.0 Cấp 2 (60 câu gồm Viết chữ Hán)', status: 'upcoming', aiReason: 'Mục tiêu >= 270/300 điểm đề thi thử mô phỏng HSK 3.0.', lessons: ['Đề thi thử mô phỏng HSK 3.0 Cấp 2', '100 chữ viết tay bắt buộc'], targetScreen: '/hsk', ctaLabel: 'Vào phòng thi' }
        ]
      },
      hsk3: {
        id: 'hsk3',
        badge: 'Trình độ HSK 3',
        learnerName: 'Lê Hoàng Long',
        currentLevel: 'HSK 3',
        targetLevel: 'HSK 4',
        streakDays: 21,
        progressPct: 91,
        vocabCount: '780 / 1.000 từ',
        aiSummary: 'Phản xạ giao tiếp rất tự nhiên sau 21 ngày nói chuyện AI. AI đẩy lộ trình lên câu phức (不仅...而且), Thi Nói bắt buộc HSK 3.0 & bước đệm 2.000 từ HSK 4.',
        focusTags: ['Câu phức HSK 3–4', '250 chữ viết tay', 'Thi Nói HSK 3.0'],
        dailyPrompt: DAILY_PROMPTS_BY_LEVEL.hsk3,
        stages: [
          { weekLabel: 'Tuần 1', title: 'Hoàn tất 1.000 từ HSK 3.0 Cấp 3 & Từ gần nghĩa', status: 'done', aiReason: 'Thuộc 780/1.000 từ, độ bền nhớ 92%.', lessons: ['Từ gần nghĩa HSK 3', 'Ôn cấp tốc 220 từ cuối'], targetScreen: '/vocab', ctaLabel: 'Ôn nốt từ vựng' },
          { weekLabel: 'Tuần 2', title: 'Diễn đạt quan điểm bằng Câu phức', status: 'active', aiReason: 'Hội thoại gần đây thiên về câu ngắn.', lessons: ['Cặp 不仅...而且 / 虽然...但是', 'Viết 120 chữ AI chấm'], targetScreen: '/skills', ctaLabel: 'Viết bài AI chấm' },
          { weekLabel: 'Tuần 3', title: 'Luyện Nghe, Đọc không Pinyin & Nói bắt buộc HSK 3.0', status: 'upcoming', aiReason: 'Chuẩn bị phần Thi Nói đồng thời của HSK 3.0 Cấp 3.', lessons: ['Luyện Nói HSK 3.0', 'Đọc hiểu không Pinyin'], targetScreen: '/skills', ctaLabel: 'Luyện Nói 3.0' },
          { weekLabel: 'Tuần 4', title: 'Thi thử mô phỏng HSK 3.0 Cấp 3 (Nghe–Đọc–Viết–Nói) & Bước đệm HSK 4', status: 'upcoming', aiReason: 'Mục tiêu >= 260/300 điểm.', lessons: ['Đề thi thử mô phỏng HSK 3.0 Cấp 3', 'Mở khóa 2.000 từ HSK 4'], targetScreen: '/hsk', ctaLabel: 'Thử sức HSK 3' }
        ]
      }
    };
  },

  async submitDailyCheckin(userId: string, userResponse: string) {
    const [user, existingLogs, currentProfile, memoryContext] = await Promise.all([
      userRepository.findSafeById(userId),
      roadmapRepository.getLogs(userId),
      learnerProfileService.getOrCreateProfile(userId),
      learnerProfileService.getPromptMemoryContext(userId)
    ]);
    const level = user?.currentLevel || 'HSK 2';
    const prompt = currentProfile.nextCheckinPromptJson || getPromptForLevel(level);
    const maxLoggedDay = existingLogs.reduce((max, l) => Math.max(max, l.dayNumber || 0), 0);
    const nextDay = (maxLoggedDay > 0 ? maxLoggedDay : user?.streak ?? 0) + 1;

    const evaluation = await evaluateDailyCheckin({
      userLevel: level,
      aiPromptHanzi: prompt.aiPromptHanzi,
      userResponse,
      memoryContext
    });

    const log = await roadmapRepository.createCheckinLog({
      userId,
      dayNumber: nextDay,
      topic: prompt.topic,
      aiPromptHanzi: prompt.aiPromptHanzi,
      aiPromptPinyin: prompt.aiPromptPinyin,
      aiPromptVi: prompt.aiPromptVi,
      userResponse,
      score: evaluation.score,
      issue: evaluation.issue,
      correction: evaluation.correction,
      actionTaken: evaluation.actionTaken
    });

    const newStage = await roadmapRepository.createStage({
      userId,
      orderIndex: 0,
      weekLabel: evaluation.newStage.weekLabel,
      title: evaluation.newStage.title,
      status: StageStatus.active,
      aiReason: evaluation.newStage.aiReason,
      lessonsJson: evaluation.newStage.lessons,
      targetScreen: evaluation.newStage.targetScreen,
      ctaLabel: evaluation.newStage.ctaLabel,
      isAiGenerated: true
    });

    const [profiled] = await Promise.all([
      learnerProfileService.ingestCheckin(userId, userResponse, evaluation),
      streakService.recordActivity(userId, `Giao tiếp AI Ngày ${nextDay}`, 'Lộ trình AI', `${evaluation.score}/10`, 10)
    ]);

    return { evaluation, log, newStage, aiProfile: profiled.profile };
  },

  async updateStageStatus(userId: string, stageId: number, status: StageStatus) {
    await roadmapRepository.updateStageStatus(stageId, userId, status);
    return { updated: true };
  },

  getPlacementTestQuestions() {
    return PLACEMENT_QUESTIONS.map((q) => ({
      id: q.id,
      hskLevel: q.hskLevel,
      skill: q.skill,
      skillLabel: q.skillLabel,
      prompt: q.prompt,
      hanzi: q.hanzi,
      pinyin: q.pinyin,
      options: q.options
    }));
  },

  evaluatePlacementTest(answers: number[]) {
    let score = 0;
    const skillStats: Record<'vocab' | 'grammar' | 'reading', { correct: number; total: number }> = {
      vocab: { correct: 0, total: 0 },
      grammar: { correct: 0, total: 0 },
      reading: { correct: 0, total: 0 }
    };

    const missedTopics: Array<{
      code: string;
      topic: string;
      category: RecurringErrorItem['category'];
      example: string;
      correction: string;
      grammarKeyword: string;
      deepLink: string;
      hskLevel: number;
    }> = [];

    const review = PLACEMENT_QUESTIONS.map((q, idx) => {
      const picked = typeof answers[idx] === 'number' ? answers[idx] : -1;
      const isCorrect = picked === q.correctIndex;
      skillStats[q.skill].total += 1;
      if (isCorrect) {
        score += 1;
        skillStats[q.skill].correct += 1;
      } else {
        missedTopics.push({
          code: `placement_q${q.id}`,
          topic: q.topicLabel,
          category: q.skill === 'grammar' ? 'grammar' : q.skill === 'reading' ? 'reading' : 'vocab',
          example: `Chưa đúng câu #${q.id} (HSK ${q.hskLevel} · ${q.skillLabel}) trong bài đánh giá đầu vào`,
          correction: q.explain,
          grammarKeyword: q.grammarKeyword,
          deepLink: q.deepLink,
          hskLevel: q.hskLevel
        });
      }

      return {
        id: q.id,
        hskLevel: q.hskLevel,
        skill: q.skill,
        skillLabel: q.skillLabel,
        prompt: q.prompt,
        hanzi: q.hanzi,
        options: q.options,
        picked,
        correctIndex: q.correctIndex,
        isCorrect,
        explain: q.explain
      };
    });

    const total = PLACEMENT_QUESTIONS.length;
    const pct = Math.round((score / total) * 100);
    const breakdown = {
      vocabPct: Math.round((skillStats.vocab.correct / Math.max(1, skillStats.vocab.total)) * 100),
      grammarPct: Math.round((skillStats.grammar.correct / Math.max(1, skillStats.grammar.total)) * 100),
      readingPct: Math.round((skillStats.reading.correct / Math.max(1, skillStats.reading.total)) * 100)
    };

    let detectedLevel = 'Mới bắt đầu (HSK 0)';
    let estimatedHsk = 1.0;
    if (score >= 8) {
      detectedLevel = 'HSK 5';
      estimatedHsk = 4.8;
    } else if (score === 7) {
      detectedLevel = 'HSK 4';
      estimatedHsk = 4.0;
    } else if (score === 6) {
      detectedLevel = 'HSK 3';
      estimatedHsk = 3.1;
    } else if (score >= 4) {
      detectedLevel = 'HSK 2';
      estimatedHsk = 2.2;
    } else if (score >= 2) {
      detectedLevel = 'HSK 1';
      estimatedHsk = 1.4;
    }

    const targetLevel = resolveTargetLevel(detectedLevel);
    const summary =
      missedTopics.length > 0
        ? `Bạn trả lời đúng ${score}/${total} câu (${pct}%). Hệ thống xác định năng lực hiện tại ở mức ${detectedLevel} (mục tiêu ${targetLevel}) và ưu tiên bổ trợ: ${missedTopics[0].topic}.`
        : `Xuất sắc! Bạn trả lời đúng tuyệt đối ${score}/${total} câu (100%). Hệ thống đề xuất lộ trình nâng cao ${detectedLevel}.`;

    return {
      score,
      total,
      pct,
      detectedLevel,
      targetLevel,
      estimatedHsk,
      breakdown,
      weakTopics: missedTopics.slice(0, 3),
      summary,
      review
    };
  },

  async submitPlacementTest(userId: string, answers: number[]) {
    const result = this.evaluatePlacementTest(answers);
    const updatedUser = await userRepository.updateProfile(userId, {
      currentLevel: result.detectedLevel,
      targetLevel: result.targetLevel
    });
    invalidateAuthUserCache(userId);

    const starterStages = buildStarterRoadmap(userId, result.detectedLevel);
    await roadmapRepository.replaceUserStages(userId, starterStages);

    if (result.weakTopics.length > 0) {
      const topWeak = result.weakTopics[0];
      await roadmapRepository.createStage({
        userId,
        orderIndex: 0,
        weekLabel: 'AI đánh giá đầu vào',
        title: `Ưu tiên củng cố: ${topWeak.topic}`,
        status: StageStatus.active,
        aiReason: `Kết quả bài đánh giá đầu vào (${result.score}/${result.total} câu → ${result.detectedLevel}): ${topWeak.correction}`,
        lessonsJson: result.weakTopics.slice(0, 3).map((t) => `Ôn trọng tâm: ${t.topic}`),
        targetScreen: topWeak.deepLink || '/grammar',
        ctaLabel: topWeak.category === 'grammar' ? 'Ôn ngữ pháp ngay' : topWeak.category === 'reading' ? 'Luyện đọc hiểu' : 'Ôn từ vựng ngay',
        isAiGenerated: true
      });
    }

    const [stages, aiProfile] = await Promise.all([
      roadmapRepository.getStages(userId),
      learnerProfileService.ingestPlacementTest(userId, {
        score: result.score,
        total: result.total,
        detectedLevel: result.detectedLevel,
        estimatedHsk: result.estimatedHsk,
        breakdown: result.breakdown,
        missedTopics: result.weakTopics
      }),
      streakService.recordActivity(
        userId,
        'Đánh giá trình độ đầu vào (Placement Test)',
        'Đánh giá',
        `${result.score}/${result.total} → ${result.detectedLevel}`,
        5
      )
    ]);

    return { result, user: updatedUser, stages, aiProfile };
  },

  async upsertAdaptiveStage(
    userId: string,
    input: {
      weekLabel: string;
      title: string;
      aiReason: string;
      lessons: string[];
      targetScreen: string;
      ctaLabel: string;
      matchKey?: string;
    }
  ): Promise<RoadmapAdjustmentInfo> {
    const activeAiStages = await roadmapRepository.findActiveAiStages(userId);
    const normTarget = input.targetScreen.trim().toLowerCase();
    const normKey = (input.matchKey || '').trim().toLowerCase();

    const matched = activeAiStages.find((st) => {
      const stTarget = (st.targetScreen || '').trim().toLowerCase();
      const stTitle = (st.title || '').trim().toLowerCase();
      if (stTarget === normTarget) return true;
      if (normKey && (stTarget.includes(normKey) || stTitle.includes(normKey))) return true;
      return false;
    });

    if (matched) {
      await roadmapRepository.updateStageById(matched.id, {
        orderIndex: 0,
        weekLabel: input.weekLabel,
        title: input.title,
        status: StageStatus.active,
        aiReason: input.aiReason,
        lessonsJson: input.lessons,
        targetScreen: input.targetScreen,
        ctaLabel: input.ctaLabel,
        createdAt: new Date()
      });
      return { action: 'updated', title: input.title, targetScreen: input.targetScreen };
    }

    // Keep at most 3 active AI-generated cards at the top of the roadmap
    if (activeAiStages.length >= 3) {
      const overflow = activeAiStages.slice(2);
      await Promise.all(
        overflow.map((old) =>
          roadmapRepository.updateStageById(old.id, {
            status: StageStatus.upcoming,
            orderIndex: 1
          })
        )
      );
    }

    await roadmapRepository.createStage({
      userId,
      orderIndex: 0,
      weekLabel: input.weekLabel,
      title: input.title,
      status: StageStatus.active,
      aiReason: input.aiReason,
      lessonsJson: input.lessons,
      targetScreen: input.targetScreen,
      ctaLabel: input.ctaLabel,
      isAiGenerated: true
    });

    return { action: 'created', title: input.title, targetScreen: input.targetScreen };
  },

  async completeAdaptiveStages(
    userId: string,
    match: { targetScreen?: string; keyword?: string }
  ): Promise<RoadmapAdjustmentInfo | null> {
    const activeAiStages = await roadmapRepository.findActiveAiStages(userId);
    const normTarget = (match.targetScreen || '').trim().toLowerCase();
    const normKw = (match.keyword || '').trim().toLowerCase();

    const toComplete = activeAiStages.filter((st) => {
      const stTarget = (st.targetScreen || '').trim().toLowerCase();
      const stTitle = (st.title || '').trim().toLowerCase();
      if (normTarget && stTarget === normTarget) return true;
      if (normKw && (stTarget.includes(normKw) || stTitle.includes(normKw))) return true;
      return false;
    });

    if (toComplete.length === 0) return null;

    await Promise.all(
      toComplete.map((st) =>
        roadmapRepository.updateStageById(st.id, {
          status: StageStatus.done
        })
      )
    );

    return {
      action: 'completed',
      title: toComplete[0].title,
      targetScreen: toComplete[0].targetScreen
    };
  }
};
