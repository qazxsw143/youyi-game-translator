# 星灯物语 · 示例脚本（仅用于演示游译的提取、翻译与回写流程）
define s = Character("Sera", color="#ffd27d")
define l = Character("Lumi", color="#8fd3ff")
define k = Character("Old Keeper", color="#c7b8ff")

label start:
    scene bg harbor_night with fade
    "A sea of warm light drifts over the harbor, each lantern carrying a wish."
    s "The lanterns are beautiful tonight... {w=0.4}aren't they?"
    l "They really are. I could watch them all night."
    s "I wished for something silly this year."
    l "Don't leave me hanging! What did you wish for?"
    s "If I tell you, it won't come true. {i}Probably.{/i}"
    l "Sera! You're impossible."
    k "Every lantern remembers the hand that lit it, child."
    k "Even the ones that burn out before dawn."
    s "Then we should light one more. For the ones still sailing home."
    "The old keeper smiled, and the lantern in his hand flared into a quiet gold."
    l "Look! The tide is turning."
    "Below the pier, thousands of reflections began to move against the current."
    s "Do you hear that? Someone is singing."
    "A voice rose from the water — soft, ancient, and impossibly close."
    l "It's the Star Lantern song. My grandmother used to hum it to me."
    s "I thought it was only a lullaby."
    k "All songs start as lullabies. The lucky ones learn how to guide ships home."
    "The melody wrapped around the harbor like a silver thread."
    k "Hold your lantern high, and don't let go. No matter what you see."
    s "What are we going to see?"
    "The dark water parted. A path of light opened between the waves, leading out to sea."
    l "Sera... is that a ship?"
    s "No. {w=0.5}It's everyone who ever wished upon these lights."
    menu:
        "Step onto the path of light.":
            s "Together, then."
            l "Together."
            jump ending_together
        "Stay on the pier and keep singing.":
            s "Someone has to keep the song alive."
            jump ending_song
        "Blow out your lantern.":
            "The harbor fell silent."
            jump ending_dark

label ending_together:
    "They stepped onto the water, and the lanterns followed."
    s "The sea feels warm. Like holding a fresh cup of tea."
    return

label ending_song:
    "Their voices rose with the tide, and the ship turned home."
    "Far out on the water, a hundred lanterns answered."
    return

label ending_dark:
    s "Wait— I didn't mean to..."
    "Far away, a single lantern answered from the dark."
    return
