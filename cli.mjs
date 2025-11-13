import { GoogleGenAI } from "@google/genai";
import readline from 'readline';
import fs from 'fs/promises';
import chalk from 'chalk';

// --- CONFIGURATION ---
const STATE_FILE = 'scraper-state.json';
const PROMPT_CHAR = chalk.green('>');

// --- STATE MANAGEMENT ---
let state = {
  sites: [],
  morningQuery: 'What are the top 3 latest news in technology?',
};

async function loadState() {
  try {
    const data = await fs.readFile(STATE_FILE, 'utf-8');
    state = JSON.parse(data);
  } catch (error) {
    // If file doesn't exist, it will be created on first save.
    if (error.code !== 'ENOENT') {
      console.error(chalk.red('Error loading state:'), error);
    }
  }
}

async function saveState() {
  try {
    await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (error) {
    console.error(chalk.red('Error saving state:'), error);
  }
}


// --- GEMINI SERVICE ---
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export async function scrapeWithGrounding(query, sites, daysBack = 30) {
  try {
    const model = 'gemini-2.5-flash';
    const today = new Date();
    const cutoff = new Date(today - daysBack * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0]; // YYYY-MM-DD

    let prompt = `
You are an investigative journalist using web sources.
Your task: find only the most recent and relevant information for the query below.
Focus on articles, press releases, or research published after ${cutoff}.
If older content appears in the search, ignore it.

Query: "${query}".
`;

    if (sites.length > 0) {
      prompt += `Scrape only the following sources: ${sites.join(', ')}.\n`;
    }

    prompt += `
Return:
- A concise, factual summary.
- The publication dates and URLs of each cited source.
- Only include content verified as recent (after ${cutoff}).
`;

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { tools: [{ googleSearch: {} }] },
    });

    const text = response.text;
    const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources = groundingChunks
      .map(c => c.web)
      .filter(Boolean)
      .reduce((acc, cur) => {
        if (!acc.find(a => a.uri === cur.uri)) acc.push(cur);
        return acc;
      }, []);

    return { text, sources };
  } catch (error) {
    console.error(chalk.red("Error calling Gemini API:"), error);
    throw new Error("Failed to fetch data from Gemini API.");
  }
}

// --- UI & COMMANDS ---

function showWelcomeMessage() {
  console.log(chalk.green(`
  ______   _______  ___   ___      __   __    _______  _______  ______    _______  _______  _______  ______     
|      | |   _   ||   | |   |    |  | |  |  |       ||       ||    _ |  |   _   ||       ||       ||    _ |    
|  _    ||  |_|  ||   | |   |    |  |_|  |  |  _____||       ||   | ||  |  |_|  ||    _  ||    ___||   | ||    
| | |   ||       ||   | |   |    |       |  | |_____ |       ||   |_||_ |       ||   |_| ||   |___ |   |_||_   
| |_|   ||       ||   | |   |___ |_     _|  |_____  ||      _||    __  ||       ||    ___||    ___||    __  |  
|       ||   _   ||   | |       |  |   |     _____| ||     |_ |   |  | ||   _   ||   |    |   |___ |   |  | |  
|______| |__| |__||___| |_______|  |___|    |_______||_______||___|  |_||__| |__||___|    |_______||___|  |_|                                                                                                                                                                                                                                                                                                           
`));
  console.log('Welcome to the Gemini Web Scraper CLI.');
  console.log('This tool uses Google Search grounding to scrape and verify information.');
  console.log(`Type ${chalk.yellow('help')} to see a list of available commands.`);
  console.log();
}

function showHelp() {
  console.log(chalk.yellow.bold('Available Commands:'));
  console.log(`  ${chalk.cyan('help')}                  - Shows this help message.`);
  console.log(`  ${chalk.cyan('add-site <url>')}        - Adds a website URL to the scraping list.`);
  console.log(`  ${chalk.cyan('list-sites')}            - Lists all saved website URLs.`);
  console.log(`  ${chalk.cyan('remove-site <url>')}     - Removes a website URL from the list.`);
  console.log(`  ${chalk.cyan('scrape <query>')}        - Scrapes the web for the given query, prioritizing saved sites.`);
  console.log(`  ${chalk.cyan('set-morning-query <query>')} - Sets the default query for the morning scrape.`);
  console.log(`  ${chalk.cyan('scrape-morning')}        - Runs the predefined morning scrape query.`);
  console.log(`  ${chalk.cyan('clear')}                 - Clears the terminal screen.`);
  console.log(`  ${chalk.cyan('exit')}                  - Exits the application.`);
}

async function processCommand(line) {
  const [cmd, ...args] = line.trim().split(' ');
  if (!cmd) return;

  switch (cmd.toLowerCase()) {
    case 'help':
      showHelp();
      break;

    case 'add-site':
      if (args.length > 0) {
        const newSite = args[0];
        if (!state.sites.includes(newSite)) {
          state.sites.push(newSite);
          await saveState();
          console.log(`Site added: ${newSite}`);
        } else {
          console.log(`Site already exists: ${newSite}`);
        }
      } else {
        console.log("Usage: add-site <url>");
      }
      break;

    case 'list-sites':
      if (state.sites.length > 0) {
        console.log(chalk.bold('Saved sites:'));
        state.sites.forEach(site => console.log(`- ${site}`));
      } else {
        console.log("No sites saved.");
      }
      break;

    case 'remove-site':
      if (args.length > 0) {
        const siteToRemove = args[0];
        if (state.sites.includes(siteToRemove)) {
          state.sites = state.sites.filter(site => site !== siteToRemove);
          await saveState();
          console.log(`Site removed: ${siteToRemove}`);
        } else {
          console.log(`Site not found: ${siteToRemove}`);
        }
      } else {
        console.log("Usage: remove-site <url>");
      }
      break;
    
    case 'set-morning-query': {
      const query = args.join(' ');
      if (!query) {
          console.log("Usage: set-morning-query <query>");
          break;
      }
      state.morningQuery = query;
      await saveState();
      console.log(`Morning query set to: "${query}"`);
      break;
    }

    case 'scrape':
    case 'scrape-morning':
      const isMorningScrape = cmd.toLowerCase() === 'scrape-morning';
      const query = isMorningScrape ? state.morningQuery : args.join(' ');
      
      if (!query) {
          console.log("Usage: scrape <query>");
          break;
      }
      
      console.log(chalk.yellow('Processing...'));
      try {
          const result = await scrapeWithGrounding(query, state.sites);
          if (isMorningScrape) {
              console.log(chalk.bold.yellow(`Morning Scrape Results for: "${query}"`));
          }
          console.log(result.text);
          if (result.sources && result.sources.length > 0) {
            console.log();
            console.log(chalk.bold.yellow('Sources:'));
            result.sources.forEach(source => {
              console.log(`- ${source.title || ''} (${chalk.cyan.underline(source.uri)})`);
            });
          }
      } catch (error) {
          console.error(chalk.red(`Error: ${error.message}`));
      }
      break;

    case 'clear':
      console.clear();
      showWelcomeMessage(); // Show welcome again after clearing
      break;

    case 'exit':
      return true; // Signal to exit

    default:
      console.log(`Command not found: ${cmd}. Type 'help' for a list of commands.`);
  }
  return false;
}

// --- MAIN APP LOOP ---
async function main() {
  if (!process.env.API_KEY) {
    console.error(chalk.red.bold('ERROR: API_KEY environment variable not set.'));
    console.error('Please set your Gemini API key and restart the application.');
    process.exit(1);
  }
  
  await loadState();
  
  console.clear();
  showWelcomeMessage();

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: `${PROMPT_CHAR} `,
  });

  rl.prompt();

  rl.on('line', async (line) => {
    const shouldExit = await processCommand(line);
    if (shouldExit) {
      rl.close();
    } else {
      console.log(); // Add a blank line for spacing
      rl.prompt();
    }
  }).on('close', () => {
    console.log(chalk.yellow('\nExiting Scraper CLI. Goodbye!'));
    process.exit(0);
  });
}

main();
