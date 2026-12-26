# -*- coding: utf-8 -*-
r"""
Build compact bidirectional Chinese-Vietnamese dictionary (`server/data/bilingual-dict.json.gz`)
combining:
  1. HSK 3.0 Levels 1-5 (`server/prisma/data/hsk1-5.json`)
  2. HSK 3.0 Levels 1-9 metadata (`complete.min.json`, drkameleon/complete-hsk-vocabulary)
  3. OpenSubtitles Mandarin frequency list (`zh_cn_50k.txt`, hermitdave/FrequencyWords)
  4. CVDICT (`CVDICT.u8`, ph0ngp/CVDICT, CC BY-SA 4.0 — 122,000+ modern Zh-Vi entries)
  5. Curated everyday / polysemous / regional (North-South VN) / modern Viet->Zh table

Run:
  python d:\nam\DATN\hanyu-ai\server\scripts\build-bilingual-dict.py
"""
import gzip
import json
import os
import re
from datetime import datetime, timezone

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SERVER_DIR = os.path.dirname(SCRIPT_DIR)
DATA_DIR = os.path.join(SERVER_DIR, "data")
HSK15_PATH = os.path.join(SERVER_DIR, "prisma", "data", "hsk1-5.json")
SCRATCH_DIR = r"C:\Users\G1\.gemini\antigravity\brain\6a41c599-cb8a-41b4-b8ad-cb6427dc1e46\scratch"
CVDICT_PATH = os.path.join(SCRATCH_DIR, "CVDICT.u8")
FREQ_PATH = os.path.join(SCRATCH_DIR, "zh_cn_50k.txt")
HSK_COMPLETE_PATH = os.path.join(SCRATCH_DIR, "complete.min.json")
OUT_PATH = os.path.join(DATA_DIR, "bilingual-dict.json.gz")

TONE_MAP = {
    "a": "āáǎàa", "e": "ēéěèe", "i": "īíǐìi",
    "o": "ōóǒòo", "u": "ūúǔùu", "ü": "ǖǘǚǜü",
    "A": "ĀÁǍÀA", "E": "ĒÉĚÈE", "I": "ĪÍǏÌI",
    "O": "ŌÓǑÒO", "U": "ŪÚǓÙU", "Ü": "ǕǗǙǛÜ",
}


def convert_syllable(syl: str) -> str:
    syl = syl.replace("u:", "ü").replace("U:", "Ü").replace("v", "ü")
    m = re.match(r"^([a-zA-ZüÜ]+)([1-5])$", syl)
    if not m:
        return syl
    base, tone = m.group(1), int(m.group(2))
    if tone == 5:
        return base
    low = base.lower()
    idx = -1
    if "a" in low:
        idx = low.index("a")
    elif "e" in low:
        idx = low.index("e")
    elif "ou" in low:
        idx = low.index("o")
    else:
        for i in range(len(low) - 1, -1, -1):
            if low[i] in "aeiouü":
                idx = i
                break
    if idx == -1:
        return base
    ch = base[idx]
    if ch in TONE_MAP:
        return base[:idx] + TONE_MAP[ch][tone - 1] + base[idx + 1:]
    return base


def numbered_to_marked(py: str) -> str:
    return " ".join(convert_syllable(tok) for tok in py.strip().split())


# Extra modern / VN-specific entries not always present in CVDICT
EXTRA_MODERN_ENTRIES = [
    ("毕业论文", "畢業論文", "bì yè lùn wén", ["luận văn tốt nghiệp", "khóa luận tốt nghiệp"], 5, 3, 0),
    ("毕业设计", "畢業設計", "bì yè shè jì", ["đồ án tốt nghiệp"], 5, 2, 0),
    ("点外卖", "點外賣", "diǎn wài mài", ["đặt đồ ăn", "đặt đồ ăn mang về"], 3, 4, 0),
    ("送外卖", "送外賣", "sòng wài mài", ["giao đồ ăn", "ship đồ ăn"], 3, 3, 0),
    ("网购", "網購", "wǎng gòu", ["mua hàng online", "mua sắm trực tuyến"], 4, 4, 0),
    ("社交媒体", "社交媒體", "shè jiāo méi tǐ", ["mạng xã hội"], 5, 4, 0),
    ("扫码", "掃碼", "sǎo mǎ", ["quét mã", "quét mã QR"], 4, 4, 0),
    ("越南河粉", "越南河粉", "yuè nán hé fěn", ["phở", "phở Việt Nam"], 0, 3, 0),
    ("奥黛", "奧黛", "ào dài", ["áo dài", "áo dài Việt Nam"], 0, 2, 0),
    ("冰奶咖啡", "冰奶咖啡", "bīng nǎi kā fēi", ["cà phê sữa đá"], 0, 2, 0),
    ("柠檬茶", "檸檬茶", "níng méng chá", ["trà chanh"], 0, 3, 0),
    ("珍珠奶茶", "珍珠奶茶", "zhēn zhū nǎi chá", ["trà sữa trân châu"], 0, 4, 0),
    ("冰茶", "冰茶", "bīng chá", ["trà đá"], 0, 3, 0),
    ("白开水", "白開水", "bái kāi shuǐ", ["nước lọc", "nước đun sôi để nguội"], 3, 4, 0),
    ("穷游", "窮遊", "qióng yóu", ["đi phượt", "du lịch bụi"], 0, 3, 0),
    ("自驾游", "自駕遊", "zì jià yóu", ["đi phượt tự lái", "du lịch tự lái"], 0, 3, 0),
    ("点赞", "點讚", "diǎn zàn", ["thả tim", "bấm thích", "like"], 4, 4, 0),
    ("下单", "下單", "xià dān", ["đặt hàng", "chốt đơn"], 4, 4, 0),
    ("早上好", "早上好", "zǎo shang hǎo", ["chào buổi sáng"], 1, 5, 0),
    ("新年快乐", "新年快樂", "xīn nián kuài lè", ["chúc mừng năm mới"], 1, 5, 0),
    ("生日快乐", "生日快樂", "shēng rì kuài lè", ["chúc mừng sinh nhật"], 1, 5, 0),
    ("回头见", "回頭見", "huí tóu jiàn", ["hẹn gặp lại", "gặp lại sau nhé"], 2, 4, 0),
    ("等一下", "等一下", "děng yī xià", ["đợi chút", "chờ một chút"], 1, 5, 0),
    ("快点", "快點", "kuài diǎn", ["nhanh lên", "mau lên"], 1, 5, 0),
    ("去医院", "去醫院", "qù yī yuàn", ["đi bệnh viện"], 1, 4, 0),
    ("找工作", "找工作", "zhǎo gōng zuò", ["tìm việc", "xin việc"], 2, 4, 0),
    ("租房", "租房", "zū fáng", ["thuê nhà", "thuê phòng trọ"], 3, 4, 0),
    ("订房间", "訂房間", "dìng fáng jiān", ["đặt phòng", "đặt phòng khách sạn"], 2, 3, 0),
    ("订票", "訂票", "dìng piào", ["đặt vé"], 2, 4, 0),
    ("肚子疼", "肚子疼", "dù zi téng", ["đau bụng"], 2, 4, 0),
    ("头疼", "頭疼", "tóu téng", ["đau đầu", "nhức đầu"], 2, 4, 0),
    ("有空", "有空", "yǒu kòng", ["rảnh", "rảnh rỗi", "có thời gian rảnh"], 2, 5, 0),
    ("好朋友", "好朋友", "hǎo péng you", ["bạn thân", "bạn tốt"], 1, 5, 0),
    ("下周", "下週", "xià zhōu", ["tuần sau", "tuần tới"], 2, 5, 0),
    ("下个月", "下個月", "xià gè yuè", ["tháng sau", "tháng tới"], 1, 5, 0),
    ("上大学", "上大學", "shàng dà xué", ["học đại học", "lên đại học"], 2, 4, 0),
    ("岘港", "峴港", "Xiàn gǎng", ["Đà Nẵng"], 0, 2, 1),
    ("胡志明市", "胡志明市", "Hú Zhì míng shì", ["Thành phố Hồ Chí Minh", "Sài Gòn"], 0, 3, 1),
    ("河内", "河內", "Hé nèi", ["Hà Nội"], 0, 3, 1),
    ("越南语", "越南語", "Yuè nán yǔ", ["tiếng Việt"], 0, 3, 1),
    ("数据结构", "數據結構", "shù jù jié gòu", ["cấu trúc dữ liệu"], 0, 3, 0),
    ("数据库", "數據庫", "shù jù kù", ["cơ sở dữ liệu"], 6, 4, 0),
    ("机器学习", "機器學習", "jī qì xué xí", ["học máy", "machine learning"], 0, 3, 0),
    ("深度学习", "深度學習", "shēn dù xué xí", ["học sâu", "deep learning"], 0, 3, 0),
    ("编程", "編程", "biān chéng", ["lập trình"], 6, 4, 0),
    ("程序员", "程序員", "chéng xù yuán", ["lập trình viên"], 6, 4, 0),
    ("应用程序", "應用程序", "yìng yòng chéng xù", ["ứng dụng", "phần mềm ứng dụng"], 6, 3, 0),
    ("方便面", "方便麵", "fāng biàn miàn", ["mì tôm", "mì gói", "mì ăn liền"], 3, 4, 0),
    ("洗手间", "洗手間", "xǐ shǒu jiān", ["nhà vệ sinh", "phòng vệ sinh (lịch sự)"], 2, 4, 0),
    ("闺蜜", "閨蜜", "guī mì", ["bạn thân nữ", "cô bạn thân"], 5, 4, 0),
    ("死党", "死黨", "sǐ dǎng", ["bạn thân chí cốt", "cạ cứng"], 0, 3, 0),
    ("大家好", "大家好", "dà jiā hǎo", ["chào mọi người", "xin chào tất cả mọi người"], 1, 5, 0),
    ("下次见", "下次見", "xià cì jiàn", ["hẹn gặp lại lần sau"], 2, 4, 0),
    ("春节快乐", "春節快樂", "chūn jié kuài lè", ["chúc mừng Tết Nguyên Đán", "chúc mừng năm mới"], 2, 4, 0),
    ("很多", "很多", "hěn duō", ["rất nhiều", "nhiều"], 1, 5, 0),
    ("男老师", "男老師", "nán lǎo shī", ["thầy giáo nam", "thầy giáo"], 1, 3, 0),
    ("女老师", "女老師", "nǚ lǎo shī", ["cô giáo nữ", "cô giáo"], 1, 3, 0),
    ("参加考试", "參加考試", "cān jiā kǎo shì", ["tham gia kỳ thi", "đi thi"], 2, 4, 0),
    ("没考上", "沒考上", "méi kǎo shàng", ["thi trượt", "không thi đỗ"], 3, 4, 0),
]

# Curated high-precision Vietnamese -> ordered Chinese equivalents with concise usage nuances
CURATED_VI = {
    # Greetings & Core Communication
    "xin chào": [("你好", "Chào phổ biến nhất (bạn bè, người ngang hàng)"), ("您好", "Chào kính trọng (người lớn tuổi, cấp trên, khách hàng)"), ("大家好", "Chào mọi người")],
    "chào": [("你好", "Xin chào (gặp mặt)"), ("打招呼", "Động từ: chào hỏi")],
    "chào buổi sáng": [("早上好", "Chào buổi sáng (thông dụng nhất)"), ("早安", "Chào buổi sáng (thân mật / văn viết)")],
    "chúc ngủ ngon": [("晚安", "Chúc ngủ ngon")],
    "tạm biệt": [("再见", "Tạm biệt (chuẩn phổ thông)"), ("拜拜", "Tạm biệt / Bye bye (thân mật, khẩu ngữ)"), ("回头见", "Hẹn gặp lại sau nhé")],
    "hẹn gặp lại": [("再见", "Hẹn gặp lại / Tạm biệt"), ("回头见", "Gặp lại sau nhé (cùng ngày/sớm gặp)"), ("下次见", "Hẹn gặp lại lần sau")],
    "cảm ơn": [("谢谢", "Cảm ơn (phổ biến nhất)"), ("感谢", "Cảm ơn, biết ơn (trang trọng hơn)"), ("多谢", "Đa tạ, cảm ơn nhiều")],
    "không có gì": [("不客气", "Đáp lại lời cảm ơn: Đừng khách sáo"), ("不用谢", "Không cần cảm ơn đâu"), ("没什么", "Không có gì đâu (khiêm tốn)")],
    "xin lỗi": [("对不起", "Xin lỗi chân thành khi mắc lỗi thật sự"), ("不好意思", "Xin lỗi nhẹ nhàng / ngại quá / làm phiền chút"), ("抱歉", "Rất lấy làm tiếc (lịch sự, công việc/văn viết)")],
    "không sao": [("没关系", "Đáp lại lời xin lỗi: Không sao đâu"), ("没事", "Không sao đâu / Không có việc gì (khẩu ngữ)")],
    "cố lên": [("加油", "Cố lên! (động viên phổ biến nhất)"), ("努力", "Nỗ lực, cố gắng")],
    "chúc mừng": [("恭喜", "Chúc mừng (dịp vui: đỗ đạt, cưới hỏi, năm mới)"), ("祝贺", "Chúc mừng (trang trọng: thành công, tốt nghiệp)")],
    "chúc mừng sinh nhật": [("生日快乐", "Chúc mừng sinh nhật")],
    "chúc mừng năm mới": [("新年快乐", "Chúc mừng năm mới (dương lịch & âm lịch)"), ("春节快乐", "Chúc mừng Tết Nguyên Đán")],
    "đợi chút": [("等一下", "Đợi một chút (khẩu ngữ)"), ("稍等", "Xin vui lòng chờ giây lát (lịch sự)")],
    "nhanh lên": [("快点", "Nhanh lên! (khẩu ngữ)"), ("赶紧", "Khẩn trương lên, mau lên")],
    "cẩn thận": [("小心", "Cẩn thận! (cảnh báo nguy hiểm, trơn trượt...)"), ("仔细", "Cẩn thận, tỉ mỉ (làm bài, kiểm tra)")],
    "bình tĩnh": [("冷静", "Bình tĩnh, điềm tĩnh (không nóng vội)"), ("镇定", "Trấn tĩnh trước tình huống khẩn cấp")],

    # Core Polysemous Verbs (Most searched by Vietnamese learners!)
    "biết": [("知道", "Biết một thông tin, sự việc (我知道了)"), ("会", "Biết làm kỹ năng qua học tập (会说中文)"), ("认识", "Quen biết người hoặc nhận biết chữ Hán")],
    "hiểu": [("懂", "Hiểu rõ nội dung nghe/đọc (听懂, 看懂)"), ("理解", "Hiểu sâu sắc, thấu hiểu cảm xúc/vấn đề"), ("明白", "Hiểu rõ ràng, minh bạch")],
    "nhớ": [("想", "Nhớ nhung người/nhà (我想你); cũng là 'muốn'"), ("想念", "Nhớ nhung da diết (trang trọng hơn 想)"), ("记得", "Nhớ thông tin, ký ức (đối lập với 'quên')"), ("记住", "Ghi nhớ kỹ vào đầu")],
    "nhớ nhà": [("想家", "Nhớ nhà (khẩu ngữ phổ biến nhất)"), ("思乡", "Nhớ quê hương (văn viết)")],
    "quên": [("忘", "Quên (khẩu ngữ ngắn: 忘了)"), ("忘记", "Quên mất (đầy đủ hơn)")],
    "muốn": [("想", "Muốn nhẹ nhàng, có ý định (我想去中国)"), ("要", "Muốn dứt khoát / đòi / cần (我要一杯咖啡)"), ("想要", "Muốn có thứ gì đó")],
    "cần": [("需要", "Cần thiết (dùng phổ biến nhất)"), ("要", "Cần / muốn (khẩu ngữ)")],
    "nên": [("应该", "Nên, phải (lời khuyên/nghĩa vụ)"), ("该", "Nên / đến lúc phải làm (khẩu ngữ)")],
    "phải": [("必须", "Bắt buộc phải (mạnh, quy định)"), ("得", "Phải làm gì (đọc děi, khẩu ngữ rất hay dùng)"), ("对", "Đúng, phải (tính từ)")],
    "có thể": [("可以", "Có thể (được phép / khả thi)"), ("能", "Có thể (có khả năng, điều kiện khách quan)"), ("可能", "Có lẽ, có khả năng xảy ra (phỏng đoán)")],
    "ăn": [("吃", "Ăn (động từ chung nhất)"), ("吃饭", "Ăn cơm / dùng bữa")],
    "uống": [("喝", "Uống (nước, trà, rượu, canh)")],
    "đi": [("去", "Đi đến nơi nào đó (去学校)"), ("走", "Đi bộ / rời đi (走路, 我走了)")],
    "về": [("回", "Quay về (nhà, nước: 回家, 回国)"), ("关于", "Về (giới từ: về vấn đề này)")],
    "đến": [("来", "Đến phía người nói"), ("到", "Đến đích / tới nơi (到了)")],
    "học": [("学习", "Học tập (đầy đủ, trang trọng & thông dụng)"), ("学", "Học (khẩu ngữ: 学中文)"), ("上课", "Đi học / lên lớp")],
    "làm": [("做", "Làm việc cụ thể (做饭, 做作业)"), ("干", "Làm (khẩu ngữ: 干什么)"), ("工作", "Làm việc (nghề nghiệp)")],
    "mua": [("买", "Mua"), ("购买", "Mua sắm (trang trọng, văn viết)")],
    "bán": [("卖", "Bán"), ("销售", "Bán hàng, tiêu thụ (kinh doanh)")],
    "xem": [("看", "Xem, nhìn, đọc (看电影, 看书)"), ("观看", "Xem, theo dõi (trận đấu, biểu diễn)")],
    "nhìn": [("看", "Nhìn, xem"), ("看见", "Nhìn thấy")],
    "nghe": [("听", "Nghe (chủ động)"), ("听见", "Nghe thấy (kết quả)")],
    "nói": [("说", "Nói (động từ phổ biến nhất)"), ("讲", "Kể, giảng giải, nói ngôn ngữ"), ("告诉", "Nói cho ai biết, bảo")],
    "đọc": [("读", "Đọc thành tiếng / học bậc học"), ("看", "Đọc thầm sách báo (看书, 看报)"), ("阅读", "Đọc hiểu (kỹ năng đọc)")],
    "viết": [("写", "Viết chữ, viết bài"), ("写作", "Viết lách, kỹ năng viết")],
    "hỏi": [("问", "Hỏi"), ("请问", "Xin hỏi (lịch sự)")],
    "trả lời": [("回答", "Trả lời câu hỏi"), ("回复", "Phản hồi tin nhắn, email")],
    "mặc": [("穿", "Mặc quần áo, đi giày tất")],
    "đeo": [("戴", "Đeo kính, đồng hồ, mũ, khẩu trang, trang sức"), ("背", "Đeo ba lô, túi trên vai (bēi)")],
    "chơi": [("玩", "Chơi, đi chơi"), ("打", "Chơi thể thao dùng tay (打篮球)"), ("踢", "Chơi bóng đá (踢足球)")],
    "ngủ": [("睡觉", "Đi ngủ, ngủ"), ("睡着", "Ngủ thiếp đi")],
    "thức dậy": [("起床", "Rời giường, thức dậy buổi sáng"), ("醒", "Tỉnh giấc")],
    "gặp": [("见面", "Gặp mặt (tự động từ: 我们见面吧)"), ("遇到", "Tình cờ gặp phải (người/khó khăn)"), ("见", "Gặp ai đó (见朋友)")],
    "giúp": [("帮", "Giúp (khẩu ngữ ngắn)"), ("帮助", "Giúp đỡ (đầy đủ)"), ("帮忙", "Giúp một tay (ly hợp từ)")],
    "tìm": [("找", "Tìm kiếm (người, đồ vật, việc làm)"), ("寻找", "Tìm kiếm (văn viết)")],
    "chờ": [("等", "Chờ, đợi"), ("等待", "Chờ đợi (trang trọng)")],
    "đợi": [("等", "Đợi, chờ"), ("等一下", "Đợi một chút")],
    "yêu": [("爱", "Yêu (tình yêu, yêu thương)"), ("恋爱", "Yêu đương (hẹn hò)")],
    "thích": [("喜欢", "Thích (phổ biến nhất)"), ("爱", "Yêu thích")],
    "ghét": [("讨厌", "Ghét, khó chịu"), ("恨", "Hận, căm ghét (mức độ mạnh)")],
    "cười": [("笑", "Cười"), ("微笑", "Mỉm cười")],
    "khóc": [("哭", "Khóc")],
    "chạy": [("跑", "Chạy"), ("跑步", "Chạy bộ thể dục")],
    "bơi": [("游泳", "Bơi lội")],
    "lái xe": [("开车", "Lái ô tô"), ("骑车", "Đi xe đạp / xe máy")],
    "chụp ảnh": [("拍照", "Chụp ảnh (hiện đại, phổ biến)"), ("照相", "Chụp ảnh (cũng rất thông dụng)")],
    "nấu ăn": [("做饭", "Nấu cơm, nấu ăn")],
    "rửa": [("洗", "Rửa tay/mặt, giặt đồ, gội đầu")],
    "mở": [("开", "Mở cửa, bật đèn/máy tính"), ("打开", "Mở ra (cửa, hộp, ứng dụng, sách)")],
    "đóng": [("关", "Đóng cửa, tắt đèn/máy"), ("关闭", "Đóng lại, tắt (phần mềm, cửa hàng)")],
    "bắt đầu": [("开始", "Bắt đầu")],
    "kết thúc": [("结束", "Kết thúc")],
    "thay đổi": [("改变", "Thay đổi (chủ động làm khác đi)"), ("变化", "Biến hóa, sự thay đổi (tự nhiên)")],
    "chuẩn bị": [("准备", "Chuẩn bị")],
    "quyết định": [("决定", "Quyết định")],
    "giới thiệu": [("介绍", "Giới thiệu")],
    "giải thích": [("解释", "Giải thích")],
    "luyện tập": [("练习", "Luyện tập (bài tập, kỹ năng)"), ("训练", "Huấn luyện, rèn luyện chuyên sâu")],
    "ôn tập": [("复习", "Ôn tập bài cũ")],
    "thi": [("考试", "Thi cử, kỳ thi"), ("参加考试", "Tham gia kỳ thi")],
    "đỗ": [("考上", "Thi đỗ vào trường"), ("及格", "Đạt điểm qua môn"), ("停", "Đỗ/đậu xe (停车)")],
    "trượt": [("没考上", "Thi trượt"), ("不及格", "Không đạt / trượt môn"), ("滑", "Trượt chân / trượt tuyết")],

    # Emotions & Adjectives
    "vui": [("开心", "Vui vẻ (khẩu ngữ rất hay dùng)"), ("高兴", "Vui mừng (HSK 1)"), ("快乐", "Vui vẻ, hạnh phúc (dùng trong lời chúc)")],
    "buồn": [("难过", "Buồn bã, khó chịu trong lòng"), ("伤心", "Đau lòng, buồn thương")],
    "hạnh phúc": [("幸福", "Hạnh phúc")],
    "tức giận": [("生气", "Tức giận, giận dỗi")],
    "lo lắng": [("担心", "Lo lắng cho ai/việc gì"), ("焦虑", "Lo âu, bất an")],
    "hồi hộp": [("紧张", "Hồi hộp, căng thẳng")],
    "thất vọng": [("失望", "Thất vọng")],
    "hối hận": [("后悔", "Hối hận")],
    "ngạc nhiên": [("惊讶", "Ngạc nhiên, kinh ngạc"), ("吃惊", "Giật mình, kinh ngạc")],
    "tò mò": [("好奇", "Tò mò")],
    "cô đơn": [("孤独", "Cô đơn"), ("寂寞", "Cô quạnh, trống trải")],
    "mệt": [("累", "Mệt (khẩu ngữ)"), ("疲劳", "Mệt mỏi (văn viết/y học)")],
    "đói": [("饿", "Đói bụng")],
    "khát": [("渴", "Khát nước")],
    "buồn ngủ": [("困", "Buồn ngủ")],
    "đẹp": [("漂亮", "Xinh đẹp (người, đồ vật, quần áo)"), ("美", "Đẹp (phong cảnh, nghệ thuật, tâm hồn)"), ("好看", "Đẹp mắt (phim hay, đồ đẹp, người ưa nhìn)")],
    "xinh": [("漂亮", "Xinh đẹp"), ("好看", "Xinh xắn, ưa nhìn")],
    "đẹp trai": [("帅", "Đẹp trai, ngầu"), ("英俊", "Tuấn tú (trang trọng)")],
    "dễ thương": [("可爱", "Dễ thương, đáng yêu")],
    "ngon": [("好吃", "Ngon (đồ ăn)"), ("好喝", "Ngon (đồ uống)")],
    "đắt": [("贵", "Đắt (giá cả)")],
    "rẻ": [("便宜", "Rẻ (giá cả)")],
    "tốt": [("好", "Tốt"), ("不错", "Khá tốt, ổn đấy"), ("优秀", "Xuất sắc")],
    "xấu": [("坏", "Xấu (tính cách, hỏng hóc)"), ("丑", "Xấu xí (ngoại hình)")],
    "lớn": [("大", "To, lớn")],
    "to": [("大", "To, lớn")],
    "nhỏ": [("小", "Nhỏ, bé")],
    "bé": [("小", "Bé, nhỏ")],
    "nhiều": [("多", "Nhiều"), ("很多", "Rất nhiều")],
    "ít": [("少", "Ít")],
    "mới": [("新", "Mới")],
    "cũ": [("旧", "Cũ (đồ vật)"), ("老", "Già, cũ kỹ / lâu năm (老朋友)")],
    "nhanh": [("快", "Nhanh")],
    "chậm": [("慢", "Chậm")],
    "sớm": [("早", "Sớm")],
    "muộn": [("晚", "Muộn (thời gian)"), ("迟到", "Đến muộn / đi trễ")],
    "trễ": [("迟到", "Đi trễ / đến muộn"), ("晚", "Muộn")],
    "gần": [("近", "Gần (khoảng cách)"), ("附近", "Ở gần đây, lân cận")],
    "xa": [("远", "Xa")],
    "cao": [("高", "Cao")],
    "thấp": [("矮", "Thấp, lùn (chiều cao người/cây)"), ("低", "Thấp (giá cả, trình độ, giọng nói)")],
    "béo": [("胖", "Béo, mập")],
    "mập": [("胖", "Mập, béo")],
    "gầy": [("瘦", "Gầy, ốm")],
    "ốm": [("生病", "Bị ốm / bị bệnh (miền Bắc)"), ("瘦", "Ốm / gầy (miền Nam)")],
    "khỏe": [("健康", "Khỏe mạnh"), ("好", "Khỏe (你好吗)")],
    "bận": [("忙", "Bận rộn")],
    "rảnh": [("有空", "Rảnh rỗi, có thời gian rảnh"), ("闲", "Nhàn rỗi")],
    "lười": [("懒", "Lười biếng")],
    "chăm chỉ": [("努力", "Chăm chỉ, nỗ lực"), ("认真", "Nghiêm túc, chăm chú"), ("勤奋", "Cần cù, siêng năng")],
    "cố gắng": [("努力", "Cố gắng, nỗ lực"), ("加油", "Cố lên!"), ("尽力", "Cố gắng hết sức")],
    "thông minh": [("聪明", "Thông minh")],
    "tốt bụng": [("善良", "Tốt bụng, lương thiện")],
    "lịch sự": [("礼貌", "Lịch sự, có phép lịch sự")],
    "kiên nhẫn": [("耐心", "Kiên nhẫn")],
    "kiên trì": [("坚持", "Kiên trì")],
    "tự tin": [("自信", "Tự tin")],
    "quan trọng": [("重要", "Quan trọng")],
    "đặc biệt": [("特别", "Đặc biệt / rất")],
    "bình thường": [("一般", "Bình thường, thông thường"), ("普通", "Phổ thông, bình thường"), ("正常", "Bình thường (không bất thường)")],
    "nguy hiểm": [("危险", "Nguy hiểm")],
    "an toàn": [("安全", "An toàn")],
    "tiện lợi": [("方便", "Tiện lợi, thuận tiện")],
    "khó": [("难", "Khó"), ("困难", "Khó khăn")],
    "khó khăn": [("困难", "Khó khăn")],
    "dễ": [("容易", "Dễ dàng"), ("简单", "Đơn giản")],
    "đơn giản": [("简单", "Đơn giản")],
    "phức tạp": [("复杂", "Phức tạp")],
    "thú vị": [("有趣", "Thú vị"), ("有意思", "Hay, thú vị (khẩu ngữ)")],
    "nhàm chán": [("无聊", "Nhàm chán, chán ngắt")],
    "sạch sẽ": [("干净", "Sạch sẽ")],
    "bẩn": [("脏", "Bẩn, dơ")],
    "dơ": [("脏", "Dơ, bẩn")],
    "yên tĩnh": [("安静", "Yên tĩnh")],
    "ồn ào": [("吵", "Ồn ào (khẩu ngữ)"), ("热闹", "Náo nhiệt, đông vui")],
    "may mắn": [("幸运", "May mắn")],
    "nóng": [("热", "Nóng (thời tiết, nước)"), ("辣", "Cay (đồ ăn)")],
    "lạnh": [("冷", "Lạnh")],
    "mát": [("凉快", "Mát mẻ")],
    "ấm": [("暖和", "Ấm áp (thời tiết, phòng)"), ("温暖", "Ấm áp (tình cảm, nắng)")],

    # Family & People (North + South VN variants!)
    "bố": [("爸爸", "Bố, ba (khẩu ngữ thân mật)"), ("父亲", "Cha (trang trọng)")],
    "ba": [("爸爸", "Ba, bố"), ("三", "Số 3")],
    "cha": [("父亲", "Cha (trang trọng)"), ("爸爸", "Cha, bố")],
    "mẹ": [("妈妈", "Mẹ, má (khẩu ngữ thân mật)"), ("母亲", "Mẹ (trang trọng)")],
    "má": [("妈妈", "Má, mẹ (miền Nam)"), ("脸颊", "Gò má")],
    "anh trai": [("哥哥", "Anh trai")],
    "chị gái": [("姐姐", "Chị gái")],
    "em trai": [("弟弟", "Em trai")],
    "em gái": [("妹妹", "Em gái")],
    "ông nội": [("爷爷", "Ông nội")],
    "bà nội": [("奶奶", "Bà nội")],
    "ông ngoại": [("外公", "Ông ngoại (phổ biến miền Nam TQ)"), ("姥爷", "Ông ngoại (phổ biến miền Bắc TQ)")],
    "bà ngoại": [("外婆", "Bà ngoại (miền Nam TQ)"), ("姥姥", "Bà ngoại (miền Bắc TQ)")],
    "chồng": [("丈夫", "Chồng (chuẩn)"), ("老公", "Ông xã / chồng (khẩu ngữ thân mật)")],
    "vợ": [("妻子", "Vợ (chuẩn)"), ("老婆", "Bà xã / vợ (khẩu ngữ thân mật)")],
    "con trai": [("儿子", "Con trai (quan hệ gia đình)"), ("男孩", "Bé trai / con trai")],
    "con gái": [("女儿", "Con gái (quan hệ gia đình)"), ("女孩", "Bé gái / con gái")],
    "gia đình": [("家庭", "Gia đình"), ("家人", "Người nhà, thành viên gia đình")],
    "bạn": [("朋友", "Bạn bè"), ("你", "Bạn (đại từ ngôi thứ 2)")],
    "bạn bè": [("朋友", "Bạn bè")],
    "bạn thân": [("好朋友", "Bạn thân, bạn tốt"), ("闺蜜", "Bạn thân nữ"), ("死党", "Bạn thân chí cốt")],
    "người yêu": [("恋人", "Người yêu (chung)"), ("男朋友", "Bạn trai"), ("女朋友", "Bạn gái")],
    "bạn trai": [("男朋友", "Bạn trai")],
    "bạn gái": [("女朋友", "Bạn gái")],
    "thầy giáo": [("老师", "Thầy/cô giáo (dùng chung)"), ("男老师", "Thầy giáo nam")],
    "cô giáo": [("老师", "Thầy/cô giáo (dùng chung)"), ("女老师", "Cô giáo nữ")],
    "giáo viên": [("老师", "Giáo viên, thầy/cô giáo"), ("教师", "Giáo viên (chức danh, văn viết)")],
    "học sinh": [("学生", "Học sinh, sinh viên")],
    "sinh viên": [("大学生", "Sinh viên đại học"), ("学生", "Học sinh, sinh viên")],
    "đồng nghiệp": [("同事", "Đồng nghiệp")],
    "sếp": [("老板", "Sếp, ông chủ"), ("上司", "Cấp trên"), ("领导", "Lãnh đạo")],
    "bác sĩ": [("医生", "Bác sĩ"), ("大夫", "Bác sĩ (khẩu ngữ miền Bắc TQ)")],
    "y tá": [("护士", "Y tá, điều dưỡng")],
    "bệnh nhân": [("病人", "Bệnh nhân"), ("患者", "Bệnh nhân (y học)")],
    "khách hàng": [("客户", "Khách hàng (doanh nghiệp, dịch vụ)"), ("顾客", "Khách mua hàng (cửa hàng, nhà hàng)")],

    # Food & Drink (incl. VN specialties & North-South variants!)
    "cơm": [("米饭", "Cơm trắng"), ("饭", "Bữa ăn / cơm")],
    "bánh mì": [("面包", "Bánh mì")],
    "phở": [("越南河粉", "Phở Việt Nam"), ("河粉", "Bánh phở / hủ tiếu")],
    "bún": [("米粉", "Bún, sợi bún gạo")],
    "mì": [("面条", "Mì sợi"), ("方便面", "Mì tôm / mì gói")],
    "mì tôm": [("方便面", "Mì tôm, mì ăn liền")],
    "mì gói": [("方便面", "Mì gói, mì ăn liền")],
    "trà sữa": [("奶茶", "Trà sữa"), ("珍珠奶茶", "Trà sữa trân châu")],
    "trà sữa trân châu": [("珍珠奶茶", "Trà sữa trân châu")],
    "trà chanh": [("柠檬茶", "Trà chanh")],
    "trà đá": [("冰茶", "Trà đá")],
    "cà phê": [("咖啡", "Cà phê")],
    "cà phê sữa đá": [("冰奶咖啡", "Cà phê sữa đá")],
    "nước": [("水", "Nước (chất lỏng)"), ("国家", "Đất nước, quốc gia")],
    "nước lọc": [("白开水", "Nước lọc đun sôi"), ("矿泉水", "Nước suối đóng chai")],
    "nước uống": [("饮料", "Đồ uống, nước giải khát"), ("水", "Nước")],
    "sữa": [("牛奶", "Sữa bò tươi"), ("奶", "Sữa nói chung")],
    "bia": [("啤酒", "Bia")],
    "rượu": [("酒", "Rượu")],
    "trà": [("茶", "Trà")],
    "thịt heo": [("猪肉", "Thịt heo / thịt lợn")],
    "thịt lợn": [("猪肉", "Thịt lợn / thịt heo")],
    "thịt bò": [("牛肉", "Thịt bò")],
    "thịt gà": [("鸡肉", "Thịt gà")],
    "cá": [("鱼", "Cá")],
    "tôm": [("虾", "Tôm")],
    "trứng": [("鸡蛋", "Trứng gà"), ("蛋", "Trứng nói chung")],
    "rau": [("蔬菜", "Rau củ nói chung"), ("青菜", "Rau xanh")],
    "trái cây": [("水果", "Trái cây, hoa quả")],
    "hoa quả": [("水果", "Hoa quả, trái cây")],
    "dưa hấu": [("西瓜", "Dưa hấu")],
    "táo": [("苹果", "Quả táo")],
    "chuối": [("香蕉", "Quả chuối")],
    "cam": [("橙子", "Quả cam"), ("橘子", "Quả quýt")],
    "dứa": [("菠萝", "Quả dứa / thơm")],
    "thơm": [("菠萝", "Quả thơm / dứa (miền Nam)"), ("香", "Thơm (mùi hương)")],
    "ngô": [("玉米", "Ngô, bắp")],
    "bắp": [("玉米", "Bắp, ngô (miền Nam)")],
    "đặt đồ ăn": [("点外卖", "Đặt đồ ăn giao tận nhà"), ("点菜", "Gọi món tại nhà hàng")],
    "quán ăn": [("饭馆", "Quán ăn nhỏ, bình dân"), ("餐厅", "Nhà hàng")],
    "nhà hàng": [("餐厅", "Nhà hàng"), ("饭店", "Nhà hàng lớn / khách sạn")],
    "bát": [("碗", "Cái bát / chén")],
    "chén": [("碗", "Cái chén ăn cơm (miền Nam)"), ("杯子", "Cái chén uống trà / cốc")],
    "đũa": [("筷子", "Đôi đũa")],
    "thìa": [("勺子", "Cái thìa / muỗng")],
    "muỗng": [("勺子", "Cái muỗng / thìa (miền Nam)")],
    "cốc": [("杯子", "Cái cốc, cái ly")],
    "ly": [("杯子", "Cái ly, cái cốc")],

    # Daily Life, Home, Transport, Travel
    "nhà": [("家", "Nhà (tổ ấm, gia đình)"), ("房子", "Ngôi nhà (kiến trúc, bất động sản)")],
    "nhà vệ sinh": [("洗手间", "Nhà vệ sinh (lịch sự, nhà hàng/trung tâm)"), ("厕所", "Nhà vệ sinh / WC (thông dụng)"), ("卫生间", "Phòng vệ sinh (trong nhà)")],
    "phòng ngủ": [("卧室", "Phòng ngủ")],
    "phòng khách": [("客厅", "Phòng khách")],
    "nhà bếp": [("厨房", "Nhà bếp")],
    "ban công": [("阳台", "Ban công")],
    "cửa sổ": [("窗户", "Cửa sổ")],
    "bàn": [("桌子", "Cái bàn")],
    "ghế": [("椅子", "Cái ghế")],
    "giường": [("床", "Cái giường")],
    "máy lạnh": [("空调", "Máy lạnh / điều hòa")],
    "điều hòa": [("空调", "Điều hòa / máy lạnh")],
    "quạt": [("风扇", "Quạt điện"), ("扇子", "Quạt cầm tay")],
    "tủ lạnh": [("冰箱", "Tủ lạnh")],
    "máy giặt": [("洗衣机", "Máy giặt")],
    "quần áo": [("衣服", "Quần áo")],
    "áo dài": [("奥黛", "Áo dài truyền thống Việt Nam")],
    "giày": [("鞋", "Giày, dép"), ("鞋子", "Đôi giày")],
    "mũ": [("帽子", "Cái mũ / nón")],
    "nón": [("帽子", "Cái nón / mũ (miền Nam)")],
    "kính": [("眼镜", "Kính mắt"), ("玻璃", "Kính / thủy tinh")],
    "đồng hồ": [("手表", "Đồng hồ đeo tay"), ("钟", "Đồng hồ treo tường")],
    "túi xách": [("包", "Túi, ba lô"), ("手提包", "Túi xách tay")],
    "chìa khóa": [("钥匙", "Chìa khóa")],
    "ví": [("钱包", "Ví tiền")],
    "ô": [("雨伞", "Cái ô / cây dù che mưa"), ("伞", "Ô, dù")],
    "dù": [("雨伞", "Cây dù / cái ô"), ("虽然", "Mặc dù (liên từ)")],
    "tắc đường": [("堵车", "Tắc đường, kẹt xe (phổ biến nhất)"), ("交通堵塞", "Ùn tắc giao thông (trang trọng)")],
    "kẹt xe": [("堵车", "Kẹt xe, tắc đường"), ("塞车", "Kẹt xe (miền Nam TQ/Hồng Kông)")],
    "xe máy": [("摩托车", "Xe máy, mô tô")],
    "xe đạp": [("自行车", "Xe đạp")],
    "ô tô": [("汽车", "Ô tô, xe hơi")],
    "xe hơi": [("汽车", "Xe hơi, ô tô")],
    "xe buýt": [("公交车", "Xe buýt (khẩu ngữ)"), ("公共汽车", "Xe buýt công cộng")],
    "tàu điện ngầm": [("地铁", "Tàu điện ngầm")],
    "máy bay": [("飞机", "Máy bay")],
    "sân bay": [("机场", "Sân bay")],
    "ga tàu": [("火车站", "Nhà ga tàu hỏa")],
    "khách sạn": [("酒店", "Khách sạn (hiện đại, phổ biến)"), ("宾馆", "Khách sạn, nhà khách")],
    "đặt phòng": [("订房间", "Đặt phòng khách sạn")],
    "đặt vé": [("订票", "Đặt vé máy bay/tàu/xe")],
    "hộ chiếu": [("护照", "Hộ chiếu")],
    "thị thực": [("签证", "Thị thực, visa")],
    "visa": [("签证", "Visa, thị thực")],
    "du lịch": [("旅游", "Du lịch")],
    "đi phượt": [("穷游", "Đi phượt tiết kiệm"), ("自驾游", "Đi phượt tự lái xe")],
    "thuê nhà": [("租房", "Thuê nhà, thuê trọ")],
    "chuyển nhà": [("搬家", "Chuyển nhà")],

    # Study, Work, Health, Tech, Finance
    "trường học": [("学校", "Trường học")],
    "đại học": [("大学", "Trường đại học")],
    "học đại học": [("上大学", "Học đại học")],
    "thư viện": [("图书馆", "Thư viện")],
    "học bổng": [("奖学金", "Học bổng")],
    "luận văn tốt nghiệp": [("毕业论文", "Luận văn tốt nghiệp, khóa luận")],
    "đồ án tốt nghiệp": [("毕业设计", "Đồ án tốt nghiệp")],
    "tốt nghiệp": [("毕业", "Tốt nghiệp")],
    "công ty": [("公司", "Công ty")],
    "đi làm": [("上班", "Đi làm (đến công ty)")],
    "tan làm": [("下班", "Tan làm, hết giờ làm")],
    "tăng ca": [("加班", "Tăng ca, làm thêm giờ")],
    "xin nghỉ phép": [("请假", "Xin nghỉ phép (đi làm hoặc đi học)")],
    "nghỉ việc": [("辞职", "Từ chức, xin nghỉ việc")],
    "thất nghiệp": [("失业", "Thất nghiệp")],
    "phỏng vấn": [("面试", "Phỏng vấn xin việc / tuyển sinh"), ("采访", "Phỏng vấn báo chí")],
    "thực tập": [("实习", "Thực tập")],
    "đi công tác": [("出差", "Đi công tác")],
    "lương": [("工资", "Tiền lương (thông dụng nhất)"), ("薪水", "Lương bổng")],
    "bệnh viện": [("医院", "Bệnh viện")],
    "nhà thuốc": [("药店", "Hiệu thuốc, nhà thuốc")],
    "uống thuốc": [("吃药", "Uống thuốc (tiếng Trung dùng 吃, không dùng 喝!)")],
    "cảm cúm": [("感冒", "Cảm lạnh, cảm cúm")],
    "sốt": [("发烧", "Bị sốt")],
    "ho": [("咳嗽", "Ho")],
    "đau đầu": [("头疼", "Đau đầu, nhức đầu")],
    "đau bụng": [("肚子疼", "Đau bụng")],
    "mất ngủ": [("失眠", "Mất ngủ")],
    "máy tính": [("电脑", "Máy tính cá nhân (phổ biến nhất)"), ("计算机", "Máy tính (thuật ngữ kỹ thuật/tin học)")],
    "điện thoại": [("手机", "Điện thoại di động / smartphone"), ("电话", "Điện thoại bàn / cuộc gọi")],
    "mạng xã hội": [("社交媒体", "Mạng xã hội")],
    "trí tuệ nhân tạo": [("人工智能", "Trí tuệ nhân tạo (AI)")],
    "lập trình": [("编程", "Lập trình")],
    "lập trình viên": [("程序员", "Lập trình viên")],
    "phần mềm": [("软件", "Phần mềm")],
    "ứng dụng": [("应用", "Ứng dụng"), ("应用程序", "Phần mềm ứng dụng")],
    "cơ sở dữ liệu": [("数据库", "Cơ sở dữ liệu")],
    "cấu trúc dữ liệu": [("数据结构", "Cấu trúc dữ liệu")],
    "mua hàng online": [("网购", "Mua sắm trực tuyến")],
    "giao hàng": [("快递", "Chuyển phát nhanh / giao hàng"), ("送外卖", "Giao đồ ăn")],
    "chuyển khoản": [("转账", "Chuyển khoản ngân hàng")],
    "quét mã": [("扫码", "Quét mã QR thanh toán")],
    "tiền mặt": [("现金", "Tiền mặt")],
    "giảm giá": [("打折", "Giảm giá, chiết khấu")],
    "miễn phí": [("免费", "Miễn phí")],
    "đặt hàng": [("下单", "Đặt hàng, chốt đơn")],
    "thả tim": [("点赞", "Thả tim, bấm thích trên mạng xã hội")],

    # Time, Weather, Geography, Languages
    "hôm nay": [("今天", "Hôm nay")],
    "ngày mai": [("明天", "Ngày mai")],
    "hôm qua": [("昨天", "Hôm qua")],
    "bây giờ": [("现在", "Bây giờ, hiện tại")],
    "tuần sau": [("下周", "Tuần sau (ngắn gọn)"), ("下个星期", "Tuần sau")],
    "tháng sau": [("下个月", "Tháng sau")],
    "năm nay": [("今年", "Năm nay")],
    "năm sau": [("明年", "Năm sau")],
    "năm ngoái": [("去年", "Năm ngoái")],
    "buổi sáng": [("早上", "Sáng sớm (6–8h)"), ("上午", "Buổi sáng (8–12h)")],
    "buổi trưa": [("中午", "Buổi trưa")],
    "buổi chiều": [("下午", "Buổi chiều")],
    "buổi tối": [("晚上", "Buổi tối")],
    "cuối tuần": [("周末", "Cuối tuần")],
    "ngày lễ": [("节日", "Ngày lễ")],
    "tết": [("春节", "Tết Nguyên Đán"), ("过年", "Ăn Tết")],
    "trung thu": [("中秋节", "Tết Trung thu")],
    "thời tiết": [("天气", "Thời tiết")],
    "mưa": [("下雨", "Động từ: trời mưa"), ("雨", "Danh từ: cơn mưa")],
    "nắng": [("晴天", "Trời nắng, quang đãng"), ("太阳", "Mặt trời / ánh nắng")],
    "gió": [("风", "Gió")],
    "mùa xuân": [("春天", "Mùa xuân")],
    "mùa hè": [("夏天", "Mùa hè")],
    "mùa thu": [("秋天", "Mùa thu")],
    "mùa đông": [("冬天", "Mùa đông")],
    "việt nam": [("越南", "Việt Nam")],
    "trung quốc": [("中国", "Trung Quốc")],
    "hà nội": [("河内", "Thủ đô Hà Nội")],
    "hồ chí minh": [("胡志明市", "Thành phố Hồ Chí Minh")],
    "sài gòn": [("胡志明市", "Thành phố Hồ Chí Minh"), ("西贡", "Sài Gòn (tên lịch sử)")],
    "đà nẵng": [("岘港", "Thành phố Đà Nẵng")],
    "bắc kinh": [("北京", "Thủ đô Bắc Kinh")],
    "thượng hải": [("上海", "Thượng Hải")],
    "tiếng trung": [("中文", "Tiếng Trung (chung, thông dụng nhất)"), ("汉语", "Tiếng Hán (học thuật, HSK)"), ("普通话", "Tiếng phổ thông")],
    "tiếng việt": [("越南语", "Tiếng Việt")],
    "tiếng anh": [("英语", "Tiếng Anh"), ("英文", "Tiếng Anh (chữ viết/văn bản)")],
}


def freq_to_tier(rank: int) -> int:
    if rank <= 0:
        return 0
    if rank <= 1500:
        return 5
    if rank <= 5000:
        return 4
    if rank <= 15000:
        return 3
    if rank <= 35000:
        return 2
    if rank <= 50000:
        return 1
    return 0


def is_dialect_or_archaic(defs: list) -> bool:
    if not defs:
        return False
    tag_re = re.compile(
        r"\((?:Đài Loan|Hồng Kông|phương ngữ|Quảng Đông|tiếng lóng|cũ|văn ngôn|từ cổ|từ mượn cổ|lỗi thời)\)",
        re.I,
    )
    tagged = sum(1 for d in defs if tag_re.search(d))
    return tagged == len(defs)


def main():
    # 1. Load frequency list
    freq_rank = {}
    with open(FREQ_PATH, encoding="utf-8") as f:
        for idx, line in enumerate(f, 1):
            parts = line.strip().split()
            if parts:
                freq_rank[parts[0]] = idx

    # 2. Load HSK 3.0 1-9 from complete.min.json
    hsk3_map = {}
    with open(HSK_COMPLETE_PATH, encoding="utf-8") as f:
        for item in json.load(f):
            s = item.get("s")
            if not s:
                continue
            best = 99
            for lv in item.get("l") or []:
                m = re.match(r"^n(\d)$", str(lv))
                if m:
                    best = min(best, int(m.group(1)))
            if best < 99:
                hsk3_map[s] = min(hsk3_map.get(s, 99), best)

    # 3. Load our verified HSK 3.0 1-5 DB JSON (highest priority Vietnamese definitions!)
    hsk15_map = {}
    with open(HSK15_PATH, encoding="utf-8") as f:
        for item in json.load(f):
            h = (item.get("hanzi") or "").strip()
            if not h:
                continue
            if h not in hsk15_map or item.get("hskLevel", 9) < hsk15_map[h].get("hskLevel", 9):
                hsk15_map[h] = item
                hsk3_map[h] = min(hsk3_map.get(h, 99), int(item.get("hskLevel", 5)))

    # 4. Parse CVDICT.u8
    line_re = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/$")
    merged = {}  # simp -> dict

    def upsert_entry(simp, trad, py, defs, hsk_lv, ftier, flags, prepend_defs=False):
        clean_trad = "" if trad == simp else trad
        if simp not in merged:
            merged[simp] = {
                "t": clean_trad,
                "p": py,
                "d": list(defs),
                "h": hsk_lv,
                "f": ftier,
                "fl": flags,
            }
        else:
            cur = merged[simp]
            if not cur["t"] and clean_trad:
                cur["t"] = clean_trad
            if not cur["p"] and py:
                cur["p"] = py
            if hsk_lv and (not cur["h"] or hsk_lv < cur["h"]):
                cur["h"] = hsk_lv
            if ftier > cur["f"]:
                cur["f"] = ftier
            # Clear proper/dialect flags if non-flagged reading exists
            cur["fl"] = cur["fl"] & flags
            existing_low = {x.lower() for x in cur["d"]}
            to_add = [x for x in defs if x.lower() not in existing_low]
            if prepend_defs:
                cur["d"] = (to_add + cur["d"])[:8]
            else:
                cur["d"] = (cur["d"] + to_add)[:8]

    # Collect all curated target hanzi so none of them get dropped
    curated_targets = set()
    for items in CURATED_VI.values():
        for h, _ in items:
            curated_targets.add(h)

    with open(CVDICT_PATH, encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            m = line_re.match(line)
            if not m:
                continue
            trad, simp, py_num, raw_defs = m.groups()
            if not re.fullmatch(r"[\u4e00-\u9fff]{1,6}", simp):
                continue

            parts = [d.strip() for d in raw_defs.split("/") if d.strip()]
            clean_defs = []
            for d in parts:
                if re.match(r"^(LT|Lượng từ|CL)\s*[:：]", d):
                    continue
                if re.match(r"^(biến thể|xem |cũng viết là|giống như |viết tắt của|họ [A-ZĐ]|tên họ|cách viết khác của)", d, re.I):
                    continue
                # Strip inline [pinyin] / hanzi cross-ref noise for cleaner Vietnamese reading
                d_clean = re.sub(r"\s*[\u4e00-\u9fff\|]+\[[^\]]+\]", "", d).strip()
                if d_clean:
                    clean_defs.append(d_clean[:140])
            if not clean_defs:
                continue

            is_proper = bool(re.match(r"^[A-Z]", py_num))
            hsk_lv = hsk3_map.get(simp, 0)
            ftier = freq_to_tier(freq_rank.get(simp, 0))
            in_curated = simp in curated_targets

            # Keep ALL HSK 1-9, ALL top 50k spoken words, ALL curated targets,
            # and ALL modern non-proper 1-4 char words (gives ~88k clean entries!)
            if not (hsk_lv > 0 or ftier > 0 or in_curated or (not is_proper and len(simp) <= 4)):
                continue

            flags = 0
            if is_proper and not in_curated:
                flags |= 1
            if is_dialect_or_archaic(clean_defs):
                flags |= 2

            py_marked = numbered_to_marked(py_num)
            upsert_entry(simp, trad, py_marked, clean_defs[:6], hsk_lv, ftier, flags)

    # 5. Merge HSK 1-5 verified Vietnamese definitions at the front (highest clarity!)
    for simp, item in hsk15_map.items():
        h_defs = [x.strip() for x in re.split(r"\s*;\s*", item.get("meaning", "")) if x.strip()]
        ftier = max(freq_to_tier(freq_rank.get(simp, 0)), 3 if item.get("hskLevel", 5) <= 2 else 2)
        upsert_entry(
            simp,
            simp,
            item.get("pinyin", ""),
            h_defs,
            int(item.get("hskLevel", 1)),
            ftier,
            0,
            prepend_defs=True,
        )

    # 6. Merge EXTRA_MODERN_ENTRIES (ensuring modern VN terms always exist)
    for simp, trad, py, defs, hsk_lv, ftier, flags in EXTRA_MODERN_ENTRIES:
        upsert_entry(simp, trad, py, defs, hsk_lv, ftier, flags, prepend_defs=True)

    # Verify every curated target exists in merged
    missing_targets = [h for h in curated_targets if h not in merged]
    if missing_targets:
        print("WARNING missing curated targets:", missing_targets)

    # Sort entries by priority (HSK 1->7, then frequency tier desc, then length asc)
    rows = []
    for simp, v in merged.items():
        rows.append([simp, v["t"], v["p"], v["d"], v["h"], v["f"], v["fl"]])

    rows.sort(
        key=lambda r: (
            0 if r[4] > 0 else 1,
            r[4] if r[4] > 0 else 99,
            -r[5],
            r[6],
            len(r[0]),
            r[0],
        )
    )

    curated_out = {
        k.lower().strip(): [{"h": h, "n": n} for h, n in v]
        for k, v in CURATED_VI.items()
    }

    payload = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "entryCount": len(rows),
        "curatedViCount": len(curated_out),
        "entries": rows,
        "curatedVi": curated_out,
    }

    os.makedirs(DATA_DIR, exist_ok=True)
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUT_PATH, "wb", compresslevel=9) as gz:
        gz.write(raw_bytes)

    gz_size = os.path.getsize(OUT_PATH)
    print(f"Built {OUT_PATH}")
    print(f"  Entries       : {len(rows):,}")
    print(f"  Curated Vi->Zh: {len(curated_out):,}")
    print(f"  Raw JSON size : {len(raw_bytes) / 1024 / 1024:.2f} MB")
    print(f"  Gzip size     : {gz_size / 1024 / 1024:.2f} MB")


if __name__ == "__main__":
    main()
