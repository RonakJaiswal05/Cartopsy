/** The questions page. Its questions and answers come from src/server/site/content.ts, like every text page, and the server adds them to the page as FAQPage data. */
import Text from './Text.tsx';

export default function Faq() {
  return <Text slug="faq" className="text--faq" />;
}
