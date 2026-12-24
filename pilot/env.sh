# Shared by the scripts beside it. Everything secret is made by setup.sh, once
# per machine, under $state.
state="${XDG_STATE_HOME:-$HOME/.local/state}/kaneo-on-calque"
database="${PILOT_DATABASE:-kaneo-on-calque-pg}"
image="${CALQUE_IMAGE:-ghcr.io/calque-sh/calque:0.8.0}"
