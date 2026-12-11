import { Command } from 'commander';
import { loginCommand } from './commands/login.ts';
import { logoutCommand } from './commands/logout.ts';
import { mcpCommand } from './commands/mcp.ts';
import { payinCommand } from './commands/payin.ts';
import { payoutCommand } from './commands/payout.ts';
import { selfUpdateCliCommand } from './commands/self-update.ts';
import { setupCommand } from './commands/setup.ts';
import { whoamiCommand } from './commands/whoami.ts';
import { CURRENT_VERSION } from './core/version.ts';

export function createCli() {
  const program = new Command();

  program
    .name('bloque')
    .description('Bloque CLI — manage accounts and cards via MCP')
    .version(CURRENT_VERSION);

  program.addCommand(setupCommand);
  program.addCommand(loginCommand);
  program.addCommand(logoutCommand);
  program.addCommand(whoamiCommand);
  program.addCommand(mcpCommand);
  program.addCommand(payinCommand);
  program.addCommand(payoutCommand);
  program.addCommand(selfUpdateCliCommand);

  program.parse();

  return program;
}
