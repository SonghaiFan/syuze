# 陈远舟的一生 · Fabula 虚构 Demo

陈远舟，74 岁，苏州退休木匠，与妻子桂兰搬到墨尔本女儿身边。年轻时在河边开木工房，晚年陪孙女安安修好一只传了两代人的小蓝船。人物、事件、图像与口述均为虚构，可用于产品展示和本地测试。

| Folder | 图片 | 文字 | 语音 |
| --- | --- | --- | --- |
| Hero | portrait.png | 手艺还在 | voice-introduction.wav（约 23 秒） |
| Space | workshop.png | 第一间木工房 | — |
| Allies | afternoon-tea.png | 桂兰的一杯茶 | voice-companion.wav（约 23 秒） |
| Magic Object | blue-boat.png | 掉漆的小蓝船 | — |
| Subplot 1 | granddaughter.png | 等风来，不着急 | voice-new-start.wav（约 27 秒） |

图片使用 Codex 内置 imagegen 生成；夫妻与祖孙照片以 portrait.png 为人物参考，以保持外貌一致。语音使用 macOS 的 Grandpa 中文合成音色，并非真人录音或声音克隆。WAV 为单声道 22050 Hz PCM。`voice-*.txt` 是合成用稿，不会作为转录或文字卡导入。

## 图像提示词摘要

- **blue-boat.png**：雨后澳洲桉树林旁的安静水湾，一只蓝漆剥落的木制玩具帆船停在湿沙上；自然家庭照片，无文字。
- **portrait.png**：74 岁中国退休木匠，银发、细金属椭圆眼镜、橄榄色开衫；墨尔本后院木工棚里修理小蓝船，自然午后光。
- **workshop.png**：1970 年代江南河边的简朴木工房，刨子、凿子、木屑、未完成的小板凳、蓝色搪瓷杯；褪色胶片质感，无人物、无文字。
- **afternoon-tea.png**：保持 portrait.png 中老人的身份，与72岁银发妻子在后院喝茶；青花杯、橘子、盆栽与秋日树荫，真实日常感。
- **granddaughter.png**：保持 portrait.png 中老人的身份和 blue-boat.png 中的船；祖父与穿黄色雨衣的七岁孙女在岸边把船轻放到浅水里，雨后柔光。

## 导入与展示

使用 README 中的本地 demo 账户设置 `FABULA_DEMO_EMAIL`、`FABULA_DEMO_PASSWORD`，运行：

```sh
node scripts/seed-demo-assets.mjs
```

只写入本机 Supabase 的 **Fabula Demo Project**。脚本可重复运行，保留已有素材位置；不会自动调用任何 AI 服务。所有文件通过现有原件保护流程上传，导入结束会下载校验 SHA-256。

打开桌面端相应文件夹，可演示图片展开/收回、独立文字、语音播放/暂停/进度/倍速、拖动与刷新恢复。这里提供的是演示素材，不代表这些浏览器交互已经在本次新增数据后逐项回归。
