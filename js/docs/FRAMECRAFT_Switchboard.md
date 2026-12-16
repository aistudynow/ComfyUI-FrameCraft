# Flow Switchboard ◈

**ID:** `FRAMECRAFT_Switchboard`  
**Category:** `◈ FrameCraft/Workflow`  
**Search Aliases:** `switchboard`, `workflow switches`, `bypass`, `mute`, `toggle group`, `framecraft`

Control switches for workflow **Groups** and selected **Nodes** from one card — supporting Bypass, Mute, **1-Active** exclusive choice mode, and inline deletion/renaming.

---

## How to Use Flow Switchboard ◈

1. **Add Groups with the Group Picker:**  
   Open the **`+ Pick group...`** dropdown at the top of the card to list all ComfyUI groups on your canvas (for example `04 KJNodes — BYPASS SWITCH`, `05 Zironic — BYPASS SWITCH`). Choosing any group adds a live **Grp** switch targeting every node inside that group's bounds.
2. **Or Add Canvas Selections:**  
   Select a Group header or one or more Nodes on the canvas, then click **`+ Selection`** to add them cleanly.
3. **Toggle `off` / `on` & Switch Modes:**
   - **`Off: Bypass` / `Off: Mute`:** choose whether `off` sets nodes to ComfyUI Bypass (`mode = 4`) or Mute (`mode = 2`).
   - **`1-Active: On` / `Off`:** turn **`1-Active: On`** when benchmarking competing branches so enabling one switch automatically bypasses/mutes all other switches on the card.
   - **`All On` / `All Off`:** enable or disable all switches on the card in one click.
   - **Double-click a label** to rename a switch, or click **`×`** to remove it.

*No wire inputs or outputs — switch configurations save inside node `properties.fc_switchboard`.*
