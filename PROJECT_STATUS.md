# Project status

type: web
repo: https://github.com/mafzalkalwardev/agent-line
live:

- [x] 0 intake done
- [x] 1 docs done
- [x] 2 github done
- [x] 3 issues done
- [x] 4 backend done
- [x] 5 frontend done
- [x] 6 review done
- [x] 7 media done
- [x] 8 readme done
- [x] 9 ship done
- [x] 10 closeout done

## Notes

- Folder and repo name: `agent-line`, chosen by Tony.
- One-line idea: a local multi-agent calling desk for a Pakistani ecommerce brand, with Asterisk and a 10-SIM GSM gateway.
- Build order after the docs: Asterisk queue and simulate trunk, then customers and click-to-call, then admin SIM settings, then the real gateway trunk.
- Issues: #1 register agents, #2 simulated inbound, #3 screen pop, #4 click-to-call and hunt, #5 gateway trunk. #2 is blocked by #1, then each later issue is blocked by the one before it.
- Follow-up #6 is the live two-browser trial. Docker Desktop is not installed on this PC.
- Release v0.1.0 is on GitHub. There is no public homepage. The desk runs on the office machine.
- Issues #1 through #5 are closed. #6 stays open.
- Graphify was skipped. `gsd-tools.cjs graphify build` exits because `gsd-core` has no `package.json`, and `graphify` is not on PATH.
