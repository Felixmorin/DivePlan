"use client";
import {registry,kinds,type Story} from '@/lib/replay/model';
import {StoryContents} from './story-renderers';
import {StorySettings} from './story-settings';
// All extension points for a story live behind one registry entry.
export const storyRegistry=Object.fromEntries(kinds.map(type=>[type,{
 ...registry[type],calculateData:type,Editor:StorySettings,Render:StoryContents,
 variants:['editorial','poster','minimal'] as const,
 validate:(story:Story)=>registry[type].schema.safeParse(story)
}])) as unknown as Record<Story['type'],typeof registry[Story['type']]&{calculateData:Story['type'];Editor:typeof StorySettings;Render:typeof StoryContents;variants:readonly string[];validate:(story:Story)=>ReturnType<typeof registry[Story['type']]['schema']['safeParse']>}>;
