// Curated for breadth of readership, geography, genre and craft.
const names = (text) =>
  text
    .trim()
    .split('|')
    .map((x) => x.trim())
export const contemporary = names(`
Stephen King | Margaret Atwood | Haruki Murakami | Toni Morrison | Ursula K. Le Guin |
Cormac McCarthy | Octavia E. Butler | Gabriel García Márquez | Kazuo Ishiguro | Michael Crichton |
George R. R. Martin | N. K. Jemisin | Neil Gaiman | Gillian Flynn | John le Carré |
Chimamanda Ngozi Adichie | Isabel Allende | Sally Rooney | Brandon Sanderson | Colson Whitehead |
Andy Weir | Donna Tartt | Zadie Smith | Terry Pratchett | Elena Ferrante |
J. K. Rowling | Ann Patchett | Ian McEwan | Barbara Kingsolver | Salman Rushdie |
Hilary Mantel | Louise Erdrich | Alice Munro | Marilynne Robinson | Alice Walker |
James Baldwin | Jhumpa Lahiri | Arundhati Roy | Min Jin Lee | Viet Thanh Nguyen |
Han Kang | Olga Tokarczuk | Orhan Pamuk | Khaled Hosseini | Elif Shafak |
Abdulrazak Gurnah | Chinua Achebe | Ngũgĩ wa Thiong’o | José Saramago | Roberto Bolaño |
Jorge Luis Borges | Italo Calvino | Umberto Eco | Milan Kundera | Thomas Pynchon |
Don DeLillo | Joan Didion | Kurt Vonnegut | Philip Roth | Joyce Carol Oates |
Raymond Carver | David Foster Wallace | George Saunders | Jonathan Franzen | Michael Chabon |
Tana French | Louise Penny | Richard Osman | Stieg Larsson | Patricia Highsmith |
Michael Connelly | James Patterson | John Grisham | Lee Child | Dan Brown |
Tom Clancy | Harlan Coben | Dennis Lehane | Karin Slaughter | Ruth Ware |
William Gibson | Neal Stephenson | Philip K. Dick | Isaac Asimov | Ray Bradbury |
Frank Herbert | Arthur C. Clarke | Douglas Adams | Kim Stanley Robinson | Margaret Weis |
Liu Cixin | Ted Chiang | Becky Chambers | Martha Wells | Nnedi Okorafor |
Robin Hobb | Robert Jordan | Diana Wynne Jones | Susanna Clarke | Joe Abercrombie |
Leigh Bardugo | Sarah J. Maas | Rebecca Yarros | Suzanne Collins | Rick Riordan |
Emily Henry | Nora Roberts | Colleen Hoover | Julia Quinn | Danielle Steel |
Diana Gabaldon | Taylor Jenkins Reid | Fredrik Backman | Jodi Picoult | Kristin Hannah |
Silvia Moreno-Garcia | Shirley Jackson | Anne Rice | Clive Barker | R. F. Kuang
`)
export const historical = names(`
Jane Austen | Charles Dickens | Virginia Woolf | Agatha Christie | Mary Shelley |
Fyodor Dostoevsky | Leo Tolstoy | Ernest Hemingway | F. Scott Fitzgerald | Mark Twain |
Charlotte Brontë | Emily Brontë | Anne Brontë | George Eliot | Thomas Hardy |
Oscar Wilde | Arthur Conan Doyle | Bram Stoker | Robert Louis Stevenson | H. G. Wells |
Jules Verne | Alexandre Dumas | Victor Hugo | Gustave Flaubert | Honoré de Balzac |
Émile Zola | Marcel Proust | Franz Kafka | Anton Chekhov | Nikolai Gogol |
Mikhail Bulgakov | James Joyce | Joseph Conrad | George Orwell | Aldous Huxley |
J. R. R. Tolkien | C. S. Lewis | H. P. Lovecraft | Edgar Allan Poe | Herman Melville |
Nathaniel Hawthorne | Louisa May Alcott | Edith Wharton | Willa Cather | Zora Neale Hurston |
William Faulkner | John Steinbeck | Raymond Chandler | Dashiell Hammett | Daphne du Maurier |
Miguel de Cervantes | William Shakespeare | Murasaki Shikibu | Cao Xueqin | Rabindranath Tagore |
Natsume Sōseki | Lu Xun | Machado de Assis | Naguib Mahfouz | E. M. Forster
`)
const featured = [...contemporary.slice(0, 20), ...historical.slice(0, 10)]
export const influences = [...new Set([...featured, ...contemporary, ...historical])]
export const genres = names(`
Literary fiction | Mystery | Science fiction | Fantasy | Romance | Historical fiction | Horror |
Medical thriller | Political thriller | Adventure | Young adult | Crime | Speculative fiction |
Thriller | Psychological thriller | Legal thriller | Techno-thriller | Espionage | Domestic suspense |
Eco-thriller | Conspiracy thriller | Action thriller | Mystery thriller | Cozy mystery | Locked-room mystery |
Detective fiction | Police procedural | Noir | Hardboiled crime | Heist | Crime comedy |
Epic fantasy | Urban fantasy | Dark fantasy | High fantasy | Low fantasy | Cozy fantasy | Historical fantasy |
Romantasy | Mythic fantasy | Sword and sorcery | Fairy tale retelling | Magical realism | Supernatural |
Hard science fiction | Space opera | First contact | Cyberpunk | Solarpunk | Steampunk | Biopunk |
Dystopian | Utopian | Post-apocalyptic | Alternate history | Time travel | Climate fiction | Science fantasy |
Contemporary romance | Historical romance | Romantic suspense | Romantic comedy | Paranormal romance |
Dark romance | LGBTQ+ romance | Small-town romance | Sports romance | Gothic romance |
Gothic fiction | Psychological horror | Folk horror | Cosmic horror | Body horror | Ghost story | Survival horror |
Contemporary fiction | Family saga | Coming of age | Book club fiction | Women’s fiction | Queer fiction |
Satire | Comedy | Dark comedy | Absurdist fiction | Experimental fiction | Epistolary novel | Bildungsroman |
Autofiction | Biographical fiction | War fiction | Western | Nautical fiction | Survival fiction | Road novel |
Children’s fiction | Middle grade | New adult | Graphic novel | Light novel | LitRPG | Progression fantasy
`)
export const fold = (v) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
export function suggestions(options, query = '', items = [], limit = Infinity) {
  const used = new Set(items.map(fold)),
    q = fold(query)
  return options
    .filter((x) => !used.has(fold(x)) && (!q || fold(x).includes(q)))
    .slice(0, q ? Infinity : limit)
}
