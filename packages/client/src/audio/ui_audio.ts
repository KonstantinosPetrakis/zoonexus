import { audioManager } from './audio_manager';

export function playUiClick(): void {
  audioManager.play('sfx_ui_click');
}

export function playUiHover(): void {
  audioManager.play('sfx_ui_hover');
}

export function playUiPanelToggle(isOpen: boolean): void {
  audioManager.play(isOpen ? 'sfx_ui_panel_open' : 'sfx_ui_panel_close');
}

export function playUiErrorBlocked(): void {
  audioManager.play('sfx_ui_error_blocked');
}

export function playUiChatSend(): void {
  audioManager.play('sfx_ui_chat_send');
}

export function playUiSummonerSwap(): void {
  audioManager.play('sfx_ui_summoner_swap');
}

export function playUiSlotSwap(): void {
  audioManager.play('sfx_ui_slot_swap');
}

export function playShopToggleSound(isOpen: boolean): void {
  audioManager.play(isOpen ? 'sfx_shop_open' : 'sfx_shop_close');
}
