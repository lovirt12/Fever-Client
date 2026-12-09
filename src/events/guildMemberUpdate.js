import { Events } from 'discord.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { logger } from '../utils/logger.js';

export default {
  name: Events.GuildMemberUpdate,
  once: false,

  async execute(oldMember, newMember) {
    try {
      if (!newMember.guild) return;

      // Server tag -> role
      const roleId = process.env.TAG_ROLE_ID;
      if (roleId) {
        const pg = newMember.user.primaryGuild;
        const hasTag =
          pg?.identityEnabled === true && pg.identityGuildId === newMember.guild.id;
        const hasRole = newMember.roles.cache.has(roleId);

        if (hasTag && !hasRole) {
          await newMember.roles.add(roleId, 'Equipped server tag');
        } else if (!hasTag && hasRole) {
          await newMember.roles.remove(roleId, 'Removed server tag');
        }
      }

      // Nickname change logging (existing code)
      if (oldMember.nickname !== newMember.nickname) {
        await logEvent({
          client: newMember.client,
          guildId: newMember.guild.id,
          eventType: EVENT_TYPES.MEMBER_NAME_CHANGE,
          data: {
            title: 'Nickname changed',
            lines: [
              `**User:** ${newMember.user.toString()} (${newMember.user.tag})`,
              `**ID:** \`${newMember.user.id}\``,
              `**Before:** ${oldMember.nickname || '*(no nickname)*'}`,
              `**After:** ${newMember.nickname || '*(no nickname)*'}`,
            ],
            thumbnail: newMember.user.displayAvatarURL({ dynamic: true }),
            userId: newMember.user.id,
          },
        });

        return;
      }
    } catch (error) {
      logger.error('Error in guildMemberUpdate event:', error);
    }
  },
};
