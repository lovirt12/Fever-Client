import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';

const INTERVAL_MS = 5 * 1000; // every 5 seconds

async function syncGuild(guild, roleId) {
  const members = await guild.members.list({ limit: 1000 });
  let added = 0;
  let removed = 0;

  for (const member of members.values()) {
    if (member.user.bot) continue;

    const pg = member.user.primaryGuild;
    const hasTag =
      pg?.identityEnabled === true && pg.identityGuildId === guild.id;
    const hasRole = member.roles.cache.has(roleId);

    try {
      if (hasTag && !hasRole) {
        await member.roles.add(roleId, 'Equipped server tag');
        added++;
      } else if (!hasTag && hasRole) {
        await member.roles.remove(roleId, 'Removed server tag');
        removed++;
      }
    } catch (err) {
      logger.error(`Tag role sync failed for ${member.user.id}:`, err);
    }
  }

    const tagged = [...members.values()].filter(
    (m) => m.user.primaryGuild?.identityEnabled === true && m.user.primaryGuild.identityGuildId === guild.id
  ).length;
  logger.info(`Tag sync: ${tagged} wear the tag, +${added} -${removed}`);
}

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    const roleId = process.env.TAG_ROLE_ID;
    if (!roleId) {
      logger.warn('TAG_ROLE_ID not set, tag role sync disabled');
      return;
    }

       let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        for (const guild of client.guilds.cache.values()) {
          try {
            await syncGuild(guild, roleId);
          } catch (err) {
            logger.error('Tag role sync error:', err);
          }
        }
      } finally {
        running = false;
      }
    };

    await run();
    setInterval(run, INTERVAL_MS);
  },
};
