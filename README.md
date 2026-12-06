# StolyT Suroi

> Play and feel it

How to use:

Nạp trực tiếp như Chrome Extension (Khuyên dùng trên PC / Kiwi Browser)
1. Mở trình duyệt Chrome / Edge / Brave (hoặc Kiwi Browser trên Android).
2. Truy cập địa chỉ `chrome://extensions/`.
3. Bật chế độ **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
4. Nhấn nút **Load unpacked** (Tải tiện ích đã giải nén).
5. Chọn thư mục dự án: `f:\suroi_freefireaim`.
6. Mở trang [suroi.io](https://suroi.io) (hoặc `http://localhost:3000`), hệ thống sẽ nạp cả bộ hỗ trợ ngắm bắn và trợ lý ném lựu đạn.

Toàn bộ tiện ích chạy độc lập, **hoàn toàn không can thiệp hay sửa đổi mã nguồn gốc của Suroi**.

---

## 1. Tính năng Nổi bật

* **Chỉ báo Hướng Đối thủ (Enemy Direction Indicator):**
  * Tích hợp trực tiếp tại góc màn hình trên thanh trạng thái HUD: Khi phát hiện đối thủ xuất hiện trong tầm, số đếm nhảy lên (`ACTIVE (1)`, `ACTIVE (2)`...), ngay cạnh đó sẽ lập tức xuất hiện mũi tên điều hướng màu đỏ xoay chuẩn xác theo hướng của đối thủ gần nhất so với nhân vật của bạn kèm theo khoảng cách thực tế (ví dụ: `12m`).
  * Chỉ báo mép màn hình (Edge Chevrons phong cách Free Fire): Hiển thị các mũi tên tam giác đỏ viền tối dọc theo 4 cạnh viền màn hình trỏ thẳng về phía từng đối thủ xuất hiện trong tầm kèm nhãn khoảng cách, giúp định vị nhanh 360 độ mà không cần liếc mắt tìm kiếm.
  * Tự động ẩn khi không có đối thủ nào trong tầm hoặc khi tắt tính năng.
  * Có công tắc bật/tắt trực tiếp trong ngăn kéo cài đặt HUD (*Enemy Direction Indicator*).
* **Tự động Thay Đạn (Auto Reload):**
  * Tự động nhận diện súng đang cầm trên tay: Khi băng đạn chưa đầy (số đạn trong hộp tiếp đạn nhỏ hơn sức chứa tối đa của súng), hệ thống sẽ tự động kích hoạt nạp đạn mà không cần người chơi phải bấm phím R.
  * Tự động hoãn khi đang xả đạn liên tục: Không làm ngắt quãng loạt bắn khi người chơi đang giữ chuột; chỉ kích hoạt ngay khi nhả chuột hoặc khi băng đạn về 0.
  * Kiểm tra đạn dự trữ thông minh: Không kích hoạt reload vô ích nếu người chơi đã cạn sạch đạn dự trữ trong balo.
  * Tôn trọng các hành động đang diễn ra: Không xung đột hay ghi đè khi nhân vật đang uống nước ngọt, quấn băng gạc, hồi máu hay cứu đồng đội.
  * Có công tắc bật/tắt trực tiếp trong ngăn kéo cài đặt HUD (*Auto Reload*).
* **Radar Bản đồ & Minimap (Map Radar):**
  * Tự động hiển thị toàn bộ người chơi (bao gồm cả đối thủ và dummy) thành những hình tròn màu trắng sắc nét (`0xffffff` với viền tương phản `0x0f172a`) trực tiếp trên cả **Minimap** (bản đồ con góc màn hình) và **Bản đồ lớn toàn màn hình** (khi nhấn M hoặc mở map).
  * Tích hợp native vào bộ chứa `_objectsContainer` của Pixi map manager nên tự động đồng bộ tỉ lệ thu phóng (zoom), xoay, dịch chuyển và mặt nạ cắt viền mà không bị lệch hay giật lag.
  * Có công tắc bật/tắt trực tiếp trong ngăn kéo cài đặt HUD (*Show Players on Map (Radar)*).
* **Vùng ngắm đỏ nhìn xuyên (See-Through Red Assist Circle):**
  * Bao quanh mỗi người chơi / dummy mục tiêu với hiệu ứng đỏ mờ trong suốt.
  * Chỉ cần di chuột hoặc rê cần ngắm vào trong vùng đỏ, tâm ngắm sẽ khóa dứt khoát 100% vào mục tiêu (không phân vân, không giật lắc).
  * Di chuột ra ngoài vùng đỏ: Lập tức trả lại quyền kiểm soát theo hướng chuột ngay tức thì.
* **Thanh gạt độ lớn vùng đỏ (Red Zone Size Slider):**
  * Tùy chỉnh quy mô từ `1.0x` đến `3.0x` (mặc định `1.5x`) trực tiếp trên HUD.
  * Mức `1.0x`: Đường kính vòng tròn bằng đúng đường kính người chơi (ôm sát thân thể người chơi).
  * Mức `3.0x`: Bán kính / đường kính vòng tròn bằng 3 lần kích thước người chơi.
  * Tương thích mượt mà với cơ chế tự động co giãn theo khoảng cách khi bật *Distance-Adaptive Scaling*.
* **Thuật toán Động học Vector Tương đối Toàn diện (Full Relative Kinematics Solver):**
  * **Hợp nhất vector chuyển động của cả Ta và Địch ($\vec{V}_{\text{rel}} = \vec{V}_{\text{enemy}} - \vec{V}_{\text{player}}$):**
    * Khi ta di chuyển, vector vận tốc của nhân vật tác động trực tiếp lên quỹ đạo xuất phát của đường đạn. Hệ thống giải quyết triệt để 4 kịch bản vật lý:
      1. *Ta đứng yên, địch di chuyển:* Ngắm đón đầu theo hướng di chuyển của địch.
      2. *Ta di chuyển, địch đứng yên:* Tự động ngắm bù góc ngược chiều chạy ($-\vec{V}_{\text{player}} \cdot t$) để triệt tiêu hoàn toàn độ trôi của đạn do chuyển động của ta tạo ra.
      3. *Cả ta và địch cùng di chuyển:* Tự động tổng hợp vector tương đối $\vec{V}_{\text{rel}}$ (chạy cùng hướng, ngược hướng, hoặc cắt chéo nhau) để viên đạn luôn va chạm chính xác vào tâm địch.
      4. *Cả hai đứng yên:* Khóa tâm trực diện vào mục tiêu.
  * **Bắt trọn vận tốc tức thời của bản thân với độ trễ 0ms:** Đọc trực tiếp trạng thái phím di chuyển (WASD / Phím mũi tên), kết hợp hệ số tốc độ di chuyển của từng loại súng trên tay và lượng Adrenaline, loại bỏ hoàn toàn độ trễ gói tin mạng và độ trễ bộ lọc làm mượt EMA.
  * **Phương trình bậc 2 đón đầu chính xác ($(\|\vec{V}_{\text{rel}}\|^2 - V_b^2)t^2 + 2(\vec{D} \cdot \vec{V}_{\text{rel}} - V_b L)t + (\|\vec{D}\|^2 - L^2) = 0$):** Tính toán thời gian bay $t$ chuẩn xác tuyệt đối theo vận tốc tương đối giữa ta và địch, chiều dài nòng súng ($L$) và độ lệch nòng ($O$).
  * **Bù độ trễ mạng & chu kỳ tick máy chủ (~35ms):** Dự đoán trước vị trí đạn xuất hiện khi máy chủ nhận được gói tin `InputPacket`.
  * **Đồng bộ hóa liên tục với InputManager:** Duy trì trạng thái `turning = true` để máy chủ liên tục cập nhật hướng quay của nhân vật ngay cả khi người chơi giữ chuột bắn và chỉ di chuyển phím WASD.
* **Tự động nhận diện vũ khí cầm trên tay:**
  * Đọc trực tiếp tốc độ đạn thực tế của súng từ mã Suroi (ví dụ Mosin 330 u/s, AK-47 260 u/s, Micro Uzi 160 u/s, L115A1 500 u/s) để dẫn đường đạn chính xác.
* **Chỉ báo trực quan Free Fire:**
  * Tâm ngắm và tia ngắm chuyển sang màu đỏ rực khi khóa mục tiêu.
  * Điểm vàng dự đoán va chạm (Lead Indicator) trực quan.
* **Xem trước hướng bắn & Cảnh báo va chạm vật cản (Bullet Trajectory & Obstacle Collision Warning):**
  * Quét Raycast thời gian thực đường đạn xuất phát từ họng súng theo góc ngắm.
  * **Tầm bắn chuẩn xác tuyệt đối theo từng loại súng (Accurate Weapon Effective Range):** Độ dài đường đạn tuân thủ chính xác cơ sở dữ liệu tầm bắn thực tế của từng vũ khí trong Suroi. Shotgun như Badlander, HP18, Model 37, USAS-12 có tầm bắn ngắn thực tế (40–50 world units); SMG/súng ngắn (70–130); súng trường (160–180); súng ngắm (250–300). Loại bỏ triệt để hiện tượng đường đạn shotgun bị kéo dài giả định trên màn hình.
  * Tự động kiểm tra va chạm với toàn bộ vật cản cứng và công trình (tường nhà kho, tường boongke, hàng rào, thùng gỗ, tảng đá) bằng thuật toán hình học và hitbox native của Suroi, ngăn chặn hoàn toàn hiện tượng tia đạn đi xuyên qua tường.
  * Khi đường đạn thông suốt: Hiển thị tia laser màu xanh lam sáng (`#06b6d4`) dẫn đường tới cự ly tối đa của súng, kết thúc bằng tâm ngắm reticle sắc nét.
  * **Biểu diễn tia đạn phản xạ (Reflected Trajectory Beam):** Khi nhắm vào bất kỳ vật cản hoặc bức tường có khả năng phản xạ đạn (`reflectBullets`), tia laser tới sẽ dừng chuẩn xác tại bề mặt tường và lập tức biểu diễn tia đạn phản xạ màu vàng cam (`#f59e0b`) dội ngược ra theo đúng vector phản xạ vật lý, kèm điểm nút dội góc và nhãn `RICOCHET (X.Xm)`.
  * Khi phát hiện va chạm vật cản không phản xạ: Tia đạn lập tức ngắt tại điểm va chạm, hiển thị vòng cảnh báo nhấp nháy, tâm dấu chéo đỏ/vàng kèm nhãn cảnh báo cự ly va chạm thực tế (ví dụ: `BLOCKED (4.2m)`).
  * Nếu mục tiêu bị che khuất sau vật cản, hiển thị đường nét đứt đỏ thể hiện đường đạn không thể xuyên qua.
  * Có công tắc bật/tắt riêng biệt trong tab Guns của HUD (*Bullet Trajectory Preview*).
* **Thanh Máu & Phần Trăm HP Đối Thủ (Enemy Health Bar):**
  * Tự động hiển thị thanh máu sắc nét kèm nhãn phần trăm máu thực tế (ví dụ: `100%`, `75%`, `28%`, hoặc `DOWNED`) ngay phía trên đầu mỗi người chơi khác trong tầm quan sát.
  * Can thiệp trực tiếp vào bộ lắng nghe sự kiện sát thương và cập nhật máu máy chủ (`updateHealthBar` & `highlightedPlayers`) để hiển thị lượng máu chính xác tức thì mỗi khi đối thủ bị bắn trúng.
  * Thanh máu thiết kế tối giản, phân cấp màu sắc tinh tế: Xanh lục an toàn (`#22c55e` khi >50%), Vàng cam trung bình (`#f59e0b` khi 25–50%), Đỏ rực báo động (`#ef4444` khi <=25% hoặc bị bắn gục).
  * Có công tắc bật/tắt trực tiếp trong tab `General` của ngăn kéo cài đặt HUD (*Enemy Health Bar*).
* **Tự động dừng bắn khi bị chắn tầm nhìn (Auto Cease-Fire on Obstacle):**
  * Tự động phát hiện chướng ngại vật cản giữa mình và mục tiêu đang khóa.
  * Khi đường ngắm bị vật cản che khuất: Lập tức can thiệp vào gói tin `InputPacket` và `InputManager`, xóa bit tấn công (`attacking = false`) để nhân vật tự động ngừng nhả đạn, tránh lãng phí đạn và không để lộ vị trí khi bắn vào tường.
  * Hiển thị cảnh báo trực quan `CEASE-FIRE` ngay dưới tâm ngắm.
  * Khi nhân vật hoặc mục tiêu di chuyển ra khỏi góc khuất: Hệ thống lập tức nhả khóa an toàn để tiếp tục xả đạn mượt mà tức thì.
  * Có công tắc bật/tắt riêng biệt trong tab Guns của HUD (*Auto Cease-Fire on Obstacle*).
* **Đoán Hướng Bắn Phản Xạ Bật Tường (Ricochet Trickshot Predictor):**
  * Tự động tính toán góc bắn vào tường và các chướng ngại vật kim loại có khả năng phản xạ đạn (`reflectBullets`) trong Suroi (thùng container kim loại, cửa boongke, két sắt, silo, tủ lạnh...) để sau khi dội tường đạn sẽ nảy trúng thẳng vào người đối thủ.
  * **Hỗ trợ phản xạ đa tầng (Multi-Bounce Ricochet):** Tự động tính toán phản xạ nhiều lần liên tiếp (tối đa 3 lần nảy theo cơ chế vật lý `reflectionCount < 3` của Suroi).
  * **Ưu tiên phản xạ ít lần nhất có thể:** Luôn ưu tiên tuyệt đối giải pháp 1 lần nảy (1-Bounce); chỉ khi đường đạn 1 lần nảy bị chặn hoặc không thể trúng đối thủ, hệ thống mới tự động nâng lên tìm kiếm giải pháp 2 lần nảy (2-Bounce), và tiếp tục lên 3 lần nảy (3-Bounce).
  * **Quy chuẩn hiển thị duy nhất 1 vùng gợi ý trên UI:** Tuân thủ chặt chẽ thiết kế tối giản, trên giao diện chỉ hiển thị **DUY NHẤT MỘT** vùng tròn gợi ý ngắm bắn tại điểm va chạm đầu tiên trên bức tường mà người chơi cần nhắm vào.
  * **Đồng bộ kích cỡ vùng tròn ngắm bắn:** Vùng tròn gợi ý trên tường có kích cỡ và bán kính tuân thủ chính xác theo thanh trượt *Red Zone Size Slider* (`1.0x` đến `3.0x`) giống hệt như vòng tròn ngắm quanh đối thủ.
  * **Tự động Khóa tâm Trickshot & Miễn trừ Dừng bắn:** Khi người chơi rê chuột vào bên trong vùng tròn gợi ý trên tường, hệ thống sẽ tự động ghim tâm (snap lock) vào đúng góc bắn phản xạ, đồng thời cơ chế *Auto Cease-Fire* sẽ tự động cho phép nổ súng vào tường để thực hiện pha bắn phản xạ hạ gục mục tiêu.
  * Có công tắc bật/tắt riêng biệt trong tab Guns của HUD (*Ricochet Trickshot Predictor*).
* **Tự động Nổ Súng theo Góc Đón Bắn (Auto Fire / Triggerbot - Phím T):**
  * **Tự động khai hỏa khi đủ điều kiện:** Người chơi không cần click chuột để bắn; hệ thống tự động bóp cò khi tâm ngắm / con trỏ chuột quét trúng vùng đón bắn hợp lệ.
  * **Hành lang đón bắn trúng Hitbox (Hit Zone Wedge):** Dự đoán vận tốc đạn đạo tương đối ($\vec{V}_{\text{player}}$ và $\vec{V}_{\text{enemy}}$, bù trễ mạng ~35ms) kết hợp bán kính vòng tròn hitbox đối thủ ($R_{\text{body}} \approx 2.25$). Hệ thống xác định chính xác dải góc mở $[\theta_{\text{min}}, \theta_{\text{max}}]$ đảm bảo mọi viên đạn bắn trong vùng này đều trúng cơ thể đối phương.
  * **Trực quan hóa 2 tia ranh giới đỏ (Visual Corridor):** Hiển thị 2 tia màu đỏ từ nòng súng mở rộng bao quanh hitbox mục tiêu giống ảnh thiết kế chiến thuật.
  * **Kiểm tra vật cản & Tầm với đạn đạo:** Chỉ tự động nổ súng khi mục tiêu nằm trong tầm bắn hiệu quả của vũ khí và đường đạn hoàn toàn thông thoáng (không bị chắn bởi cây, đá, tường, thùng gỗ).
  * **Cơ chế xả đạn theo từng dòng súng:**
    * *Súng trường / súng máy tự động (Rifles, LMGs, SMGs):* Giữ chuột xả đạn liên tục (`attacking = true`).
    * *Súng bắn từng phát / bán tự động (Shotguns, DMRs, Snipers, Pistols):* Tự động nhấp nhả nhịp nhàng (`pulsed clicks`) theo đúng chỉ số giãn cách bắn `fireDelay` của vũ khí để server Suroi nhận diện từng phát bắn mà không kẹt cò.
  * **Bảo toàn thao tác chuột vật lý:** Khi chuột rời khỏi vùng đón, hệ thống chỉ ngắt bắn nếu người chơi không tự ấn giữ chuột trái.
  * **Tùy chỉnh độc lập:** Có mục cài đặt riêng **AUTO FIRE** trong bảng điều khiển HUD và phím tắt nhanh `[T]`.
* **Tự động Bám đuổi & Quay người Hitbox Cận chiến (Target Pursuit & Hitbox Lock - `suroi_melee_assist.js`):**
  * **Chỉ kích hoạt khi cầm vũ khí cận chiến (Melee) hoặc tay không (Fists):** Hệ thống phân tách triệt để, khi cầm súng (Guns) hoặc ném lựu đạn (Throwables) thì việc click/bắn vào địch sẽ hoạt động thuần túy tự nhiên theo cơ chế ngắm bắn, tuyệt đối không bị kéo chạy lại gần.
  * **Bám sát nút mục tiêu (Glued Pursuit):** Khi tiếp cận, hệ thống không bị khựng lại mà liên tục duy trì vector di chuyển áp sát tối đa thân đối thủ. Kể cả khi đối phương cố tình lùi hoặc né tránh, nhân vật vẫn giữ chặt khoảng cách cận chiến dính sát không rời.
  * **Tự động quay người chuẩn xác đón đầu Hitbox vũ khí:** Tính toán chính xác độ lệch tâm vũ khí (`offset`), bán kính đánh (`radius`), độ trễ vung đòn (`hitDelay`) và bù độ trễ mạng server (~35ms). Nhân vật tự động xoay người để vòng tròn hitbox vũ khí chạm trực diện vào hitbox đối thủ, đảm bảo mọi phát đấm/chém đều trúng 100%.
  * **Đánh thường và sử dụng vũ khí hoàn toàn tự nhiên:** Thao tác chuột trái truyền thẳng vào game, nhân vật có thể đấm thường, vung vũ khí linh hoạt theo ý muốn.
  * **Ưu tiên tuyệt đối phím di chuyển của người chơi (Manual WASD Override):** Khi đang rượt đuổi, bất cứ khi nào người chơi bấm các phím di chuyển (W, A, S, D), nhân vật sẽ ngay lập tức di chuyển theo lệnh của người chơi mà không bị ghi đè, trong khi các tính năng khác (tự động căn góc xoay người hitbox, đảm bảo đánh trúng 100%) vẫn hoạt động liên tục. Khi nhả phím di chuyển, hệ thống tự động bám đuổi tiếp tục.
  * **Hủy bám đuổi thuận tiện:** Nhấp chuột phải, phím Escape, hoặc đổi sang súng/lựu đạn/vật phẩm hồi máu lập tức dừng chế độ rượt đuổi.
  * **Chỉ báo trực quan:** Khung ngắm mục tiêu hiển thị màu xanh lam (`PURSUIT`) khi đang tiếp cận, và lập tức chuyển sang màu xanh ngọc bích rực rỡ (`HITBOX LOCKED`) khi đã vào tầm đánh đảm bảo trúng.
  * **Có công tắc bật/tắt:** Trực tiếp trong tab `Melee` của ngăn kéo cài đặt HUD (*Target Pursuit Run*).
* **Trợ lý Ném Lựu đạn Canh nổ Chuẩn xác (Frag Cooking & Airburst Auto-Throw - `suroi_frag_assist.js`):**
  * **Đếm ngược thời gian phát nổ trực quan trên màn hình:** Khi cầm lựu đạn trên tay và mở chốt (bằng cách click hoặc giữ chuột trái), hệ thống lập tức hiển thị thanh đếm ngược thời gian phát nổ (ví dụ: `GRENADE FUSE: 3.42s`) với thanh tiến trình màu sắc thông minh (Xanh lục khi an toàn, Vàng cam khi đang canh, Đỏ rực khi sắp nổ).
  * **Giải toán Động học Đạn đạo Tương đối Chuẩn xác (Exact Relative Ballistic Kinematics Solver):**
    * Tích hợp chính xác tích phân giảm tốc giải tích $\gamma(t)$ của Suroi (lực cản không khí $0.7$, thời gian trên không $0.9099\text{s}$, lực ma sát mặt đất $3.0$).
    * **Xử lý triệt để trường hợp người chơi vừa di chuyển vừa ném:** Vị trí xuất phát của người chơi được tính toán đón trước theo thời gian canh nổ ($\vec{P}_{p,\text{rel}} = \vec{P}_p + \vec{V}_p \cdot T_{\text{wait}}$), kết hợp bù trừ độ lệch vận tốc server ($\vec{V}_{p,\text{server}}$) thay vì trừ cứng vector vận tốc pixel màn hình.
    * **Khắc phục triệt để lỗi ném gần / ném quá lực do sai lệch Camera Scope:** Thay vì gửi sự kiện chuột giả định qua màn hình (vốn bị phóng đại hoặc thu nhỏ sai lệch theo độ phóng đại kính ngắm 1x/2x/4x/8x/15x), hệ thống can thiệp và ghi trực tiếp `distanceToMouse = \text{speed} / 1.5` chuẩn xác vào đối tượng `InputManager` của Suroi trước khi gửi gói tin `InputPacket` lên server.
    * **Khóa bảo vệ tham số ném (Throw Protection Lock 180ms):** Ngăn chặn hoàn toàn việc rung lắc chuột vật lý của người chơi làm méo mó `distanceToMouse` ngay tại thời điểm nhả ném.
  * **Tự động Canh thời gian và Ném chuẩn xác (Airburst Auto-Throw):** Khi đang giữ chuột trái (đã tháo chốt) mà con trỏ chuột di vào vùng tròn đỏ quanh địch:
    * Hệ thống giải phương trình hội tụ 3 vòng lặp để tìm thời gian bay $T_{\text{flight}}$ và thời gian chờ $T_{\text{wait}} = T_{\text{fuse}} - T_{\text{flight}}$.
    * Khi thời gian nổ còn lại vừa vặn bằng thời gian bay ($T_{\text{wait}} \le 0.035\text{s}$), hệ thống **tự động phóng lựu đạn theo hướng và lực ném đã tính toán ngay cả khi người chơi vẫn đang giữ chuột**.
    * Lựu đạn vừa tiếp cận mục tiêu là phát nổ ngay lập tức (Airburst Detonation) với 0 giây phản xạ, đối thủ hoàn toàn không thể né tránh.
  * **Cảnh báo Vật cản trên Đường ném (Obstacle Path Raycast Alert):**
    * Tự động quét và phát hiện các vật cản (cây, đá, tường, thùng gỗ, nhà cửa) cắt ngang quỹ đạo ném lựu đạn bằng thuật toán kiểm tra giao điểm đường thẳng với hitbox vật cản.
    * Khi đường ném thông thoáng: Toàn bộ chỉ báo (vùng khóa mục tiêu, đường bay nét đứt, vòng tròn bán kính sát thương) hiển thị màu **Vàng hoàng kim** (`#fbbf24`).
    * Khi phát hiện vật cản cản trở đường ném: Lập tức chuyển toàn bộ hiển thị sang màu **Đỏ cảnh báo** (`#ef4444`), đánh dấu vị trí va chạm bằng điểm chốt đỏ trên quỹ đạo ném và hiển thị trạng thái `PATH BLOCKED (OBSTACLE DETECTED)` trên HUD.
  * **Chế độ An toàn Chống Tự nổ (Suicide Prevention):** Nếu thời gian nổ còn dưới $0.08\text{s}$ mà người chơi vẫn chưa ném (hoặc mục tiêu ngoài tầm), hệ thống sẽ tự động kích hoạt ném khẩn cấp để bảo vệ người chơi không bị nổ chết trên tay.
* **Cảnh báo Vùng Lỗi Dịch Chuyển Xuống Hầm (Bunker Glitch Alert - Phím B):**
  * Tự động quét và phát hiện các miệng hầm và bậc thang hầm (`bunker_stair`, `fulcrum_bunker_stair`, `small_bunker_entrance`...).
  * Vẽ trực quan **Vùng đỏ cảnh báo (Glitch Zone)** tại hai mép sườn bên hông cầu thang - nơi hàm `resolveStairInteraction()` của server bị lỗi hình học khiến người chơi bị kéo tụt xuống tầng hầm (`Layer: -1 / -2`) và gây lag máy chủ (10-step collision loop).
  * Hiển thị bảng giám sát HUD thời gian thực: `BUNKER GLITCH MONITOR [B]` hiển thị tầng hiện tại (`Layer 0`, `-1`, `-2`) và khoảng cách tới hầm gần nhất.
  * Mũi tên định vị mép màn hình trỏ hướng tới miệng hầm gần nhất khi ở xa.
* **Bảng điều khiển tối giản (Minimalist HUD):**
  * Nút trạng thái gọn gàng ở góc dưới màn hình. Nhấn để mở rộng ngăn kéo cài đặt.
  * Phân cấp tab chuyên nghiệp: `GUNS`, `MELEE`, `GRENADES`, `GENERAL`.
  * Không sử dụng emoji, phân cấp nút bấm rõ ràng, đầy đủ thanh trượt chỉnh độ nhạy, bật/tắt dự đoán, radar, tự động nạp đạn và bám địch cận chiến.

---

## 2. Hướng dẫn Cài đặt & Kiểm thử

Dự án cung cấp 2 phương thức kiểm thử thuận tiện:

### Cách 1: Nạp trực tiếp như Chrome Extension (Khuyên dùng trên PC / Kiwi Browser)
1. Mở trình duyệt Chrome / Edge / Brave (hoặc Kiwi Browser trên Android).
2. Truy cập địa chỉ `chrome://extensions/`.
3. Bật chế độ **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
4. Nhấn nút **Load unpacked** (Tải tiện ích đã giải nén).
5. Chọn thư mục dự án: `f:\suroi_freefireaim`.
6. Mở trang [suroi.io](https://suroi.io) (hoặc `http://localhost:3000`), hệ thống sẽ nạp cả bộ hỗ trợ ngắm bắn và trợ lý ném lựu đạn.

---

### Cách 2: Dùng qua Tampermonkey / Violentmonkey (Cực kỳ nhanh)
1. Cài đặt tiện ích mở rộng [Tampermonkey](https://www.tampermonkey.net/) trên trình duyệt của bạn.
2. Mở dashboard của Tampermonkey -> Chọn **Create a new script** (+).
3. Sao chép nội dung từ file [`suroi_aim_assist.user.js`](file:///f:/suroi_freefireaim/suroi_aim_assist.user.js) (Aim Assist & Radar & Melee) và [`suroi_frag_assist.user.js`](file:///f:/suroi_freefireaim/suroi_frag_assist.user.js) (Frag Assistant) dán vào trình soạn thảo.
4. Nhấn `File -> Save` (hoặc `Ctrl + S`).
5. Vào game [suroi.io](https://suroi.io) để trải nghiệm ngay.

---

## 3. Cấu trúc Dự án Chuẩn Công nghiệp (Modular Architecture)

Mã nguồn được phân rã thành các module ES chuẩn công nghiệp (Single Responsibility Principle) nằm trong thư mục [`src/`](file:///f:/suroi_freefireaim/src/), kèm công cụ tự động đóng gói [`build.py`](file:///f:/suroi_freefireaim/build.py) không phụ thuộc external libraries.

```
f:/suroi_freefireaim/
├── src/                               # Mã nguồn phân rã dạng ES Modules
│   ├── guards.js                      # Safety hooks, popup block, InputManager/GameConsole hooks
│   ├── math/
│   │   ├── geometry.js                # Toán học vector thuần túy, góc, giao điểm raycast
│   │   └── hitboxes.js                # Trích xuất hitbox native Suroi (AABB, circle, polygon)
│   ├── config/
│   │   └── config.js                  # Cấu hình mặc định, lưu/tải localStorage
│   ├── core/
│   │   ├── state.js                   # State container trung tâm
│   │   ├── hooks.js                   # PIXI Object.prototype hook, player/obstacle registry
│   │   ├── websocket.js               # WebSocket wrapper, can thiệp InputPacket (Type 1)
│   │   ├── kinematics.js              # EMA velocity filter, bắt vận tốc tức thời ta & địch
│   │   └── obstacles.js               # Quét vật cản, layer, kiểm tra chắn tia đạn
│   ├── data/
│   │   └── weapons.js                 # Dữ liệu vũ khí, súng, cận chiến, lựu đạn
│   ├── ballistics/
│   │   └── intercept.js               # Giải phương trình bậc 2 đón đầu đạn đạo tương đối
│   ├── ricochet/                      # Động cơ dự đoán phản xạ dội tường 4 tầng tối ưu
│   │   ├── segments.js                # Trích xuất bề mặt phẳng phản xạ từ vật cản
│   │   ├── analytical.js              # Tầng 1: Giải tích phản xạ gương 1 lần nảy O(1)
│   │   ├── sectorSweep.js             # Tầng 2: Quét hình nón 2 lần nảy có định hướng
│   │   └── predictor.js               # Điều phối 4 tầng, time-slicing cache, tính điểm
│   ├── aim/
│   │   ├── smoothing.js               # Bộ điều khiển góc xoay mượt mà 30 rad/s
│   │   ├── inputSync.js               # Bắn synthetic PointerEvent vào Suroi InputManager
│   │   └── controller.js              # Bộ giải quyết khóa tâm dứt khoát (Zero hesitation)
│   ├── render/
│   │   ├── canvas.js                  # Khởi tạo overlay canvas, worldToScreen
│   │   ├── trajectory.js              # Raycast đường đạn, tia phản xạ, cảnh báo vật cản
│   │   ├── ricochetVisuals.js         # Vòng gợi ý dội tường, crosshair pip, huy hiệu
│   │   ├── grenadeVisuals.js          # Quỹ đạo ném lựu đạn, đếm ngược nổ, danger zone
│   │   ├── targetVisuals.js           # Vòng đỏ quanh địch, điểm lead, bunker glitch alert
│   │   └── radar.js                   # Radar bản đồ nhỏ và bản đồ lớn toàn màn hình
│   ├── ui/
│   │   ├── telemetry.js               # Đo vận tốc góc người dùng, đồng hồ đo trên HUD
│   │   ├── autoReload.js              # Cơ chế tự động thay đạn thông minh
│   │   ├── hud.js                     # Bảng điều khiển tối giản, ngăn kéo, nút bấm
│   │   └── hotkeys.js                 # Lắng nghe chuột, bàn phím WASD, phím tắt V, B
│   ├── scanner.js                     # Quét thực thể scene PIXI, lọc đồng đội, tính toán đón đầu
│   └── index.js                       # Điểm khởi chạy (Bootstrap, loop, Public API)
│
├── suroi_autofire.js                  # Mod Auto Fire / Triggerbot độc lập (Phím T)
│
├── build.py                           # Bundler Python zero-dependency tự động đóng gói
├── build.ps1                          # Script chạy build nhanh trên PowerShell Windows
├── package.json                       # Định nghĩa metadata và npm scripts
├── manifest.json                      # Khai báo Chrome Extension Manifest V3
├── content.js                         # Content script nạp engine vào MAIN world
├── suroi_aim_assist.js                # Bản đóng gói cho Chrome Extension (MAIN world)
├── suroi_aim_assist.user.js           # Bản đóng gói cho Tampermonkey Userscript
├── suroi_melee_assist.js              # Melee Pursuit Runner (Đuổi cận chiến, WASD ưu tiên)
├── suroi_frag_assist.js               # Frag Assistant (Trợ lý ném lựu đạn)
├── suroi_frag_assist.user.js          # Bản Userscript Frag Assistant
├── suroi_autofire.js                  # Auto Fire / Triggerbot độc lập (Phím Y hoán đổi)
├── suroi_autofire.user.js             # Bản Userscript Auto Fire độc lập (Phím Y)
└── README.md                          # Tài liệu hướng dẫn
```

### Quy trình Đóng gói (Build Workflow)

Khi chỉnh sửa bất kỳ module nào trong thư mục `src/`, chạy lệnh đóng gói sau để tự động biên dịch ra 2 bản phân phối `suroi_aim_assist.js` và `suroi_aim_assist.user.js`:

```powershell
# Cách 1: Sử dụng Python
python build.py

# Cách 2: Sử dụng PowerShell
.\build.ps1

# Cách 3: Sử dụng npm (nếu môi trường có Node.js)
npm run build
```

Hệ thống bundler tự động:
1. Nối các module theo đúng thứ tự phụ thuộc topo (Dependency Order).
2. Xóa bỏ từ khóa `import` và `export` trong ES modules.
3. Đóng gói trong closure IIFE an toàn (ngăn rò rỉ biến toàn cục).
4. Tự động thêm khối metadata `==UserScript==` cho bản Tampermonkey.
5. Kiểm tra tính toàn vẹn cú pháp (cân bằng ngoặc nhọn `{}` ngoặc đơn `()` ngoặc vuông `[]`).
