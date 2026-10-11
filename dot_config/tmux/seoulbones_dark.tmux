# From: gitlab.com/mcchris/zenbones.nvim
# Commit: 26776f59770a96f8ebccdb3039bc264d23d9d85c

set -g status-left ' #[fg=#E8E8E8,bold]#{s/root//:client_key_table} '
set -g status-right ' #[fg=#E8E8E8,bold] [#S] #[fg=#E8E8E8,bold] [%d/%m] #[fg=#E8E8E8,bold] [%I:%M%p]#[fg=#E8E8E8] #{pomodoro_status}'
set -g status-style fg='#E8E8E8',bg='#4B4B4B'

set -g window-status-current-style fg='#E8E8E8',bg='#777777',bold

set -g pane-border-style fg='#A5A6C5'
set -g pane-active-border-style fg='#A5A6C5'

set -g message-style fg='#E8E8E8',bg='#777777'

set -g display-panes-active-colour '#E8E8E8'
set -g display-panes-colour '#A5A6C5'

set -g clock-mode-colour '#E8E8E8'

set -g mode-style fg='#E8E8E8',bg='#777777'
