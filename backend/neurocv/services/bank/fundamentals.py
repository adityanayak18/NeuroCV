"""Original computer-science fundamentals for software roles: data structures and algorithms, OOP, DBMS,
operating systems and computer networks. Common in campus and fresher interviews. Difficulty: 1 easy, 2 standard, 3 hard."""

from neurocv.services.bank.schema import q

T = "technical"

DSA = [
    q("swe-t-array-vs-linked-list", "swe", T, 1,
      "Compare arrays and linked lists. When would you choose each?",
      [("Memory layout", "contiguous|next to each other|pointer|node|next reference"),
       ("Index access cost", "random access|index|o(1) access|o(n) access|traverse"),
       ("Insert and delete cost", "insert|delete|shift|o(n) insert|o(1) insert"),
       ("Cache friendliness", "cache|locality|memory overhead|extra memory"),
       ("Choosing between them", "choose|prefer|use an array when|use a linked list when|depends")],
      ["Think about how each one is stored in memory.", "What does it cost to insert in the middle of each?"],
      "An array stores elements in contiguous memory, so index access is O(1) and it is cache friendly, but an insert or delete in the middle "
      "has to shift elements, which is O(n). A linked list stores nodes joined by a next pointer: insert and delete at a known node are O(1), "
      "but access by index means you traverse from the head, O(n), with extra memory per node and poor locality. Prefer an array when you mostly "
      "read by index; use a linked list when you insert and delete often at known positions.",
      probes=[("Cache friendliness", "Why can an array beat a linked list in practice even when the big-O is the same?")],
      mis=[("linked list access is o(1)|linked lists have fast random access", "Reaching the k-th node of a linked list means walking k nodes: O(n).")]),
    q("swe-t-stack-queue", "swe", T, 1,
      "What is the difference between a stack and a queue? Give a real use for each.",
      [("Stack is LIFO", "lifo|last in first out|last in, first out|push and pop|top of the stack"),
       ("Queue is FIFO", "fifo|first in first out|first in, first out|enqueue|dequeue"),
       ("Stack use case", "undo|call stack|function call|backtrack|parenthes|browser back|recursion"),
       ("Queue use case", "bfs|breadth|task queue|job queue|scheduling|printer|buffer|request"),
       ("Operation cost", "o(1)|constant time")],
      ["Think about which element comes out first.", "Where does your browser's back button or a print queue fit?"],
      "A stack is LIFO, last in first out: push and pop work on the top of the stack, as in undo, the function call stack, or matching "
      "parentheses. A queue is FIFO, first in first out: enqueue at the back and dequeue at the front, as in BFS, a job queue or a printer buffer. "
      "Both operations are O(1) with an array or linked list.",
      probes=[("Queue is FIFO", "How would you build a queue using two stacks?")]),
    q("swe-t-binary-search", "swe", T, 1,
      "How does binary search work, what does it need, and what is its time complexity?",
      [("Sorted input", "sorted|ordered|monoton"),
       ("Halving the range", "middle|mid|half|halve|discard half"),
       ("Logarithmic time", "o(log n)|log n|logarithmic"),
       ("Boundaries and termination", "low|high|left|right|boundar|off by one|overflow|loop ends")],
      ["What must be true about the data first?", "How much of the range is left after each step?"],
      "Binary search needs sorted input. Compare the target with the middle element and discard half of the range each step, moving the low or "
      "high boundary, so it takes O(log n) time. Get the boundaries right: stop when low passes high, avoid off by one errors, and compute mid "
      "as low + (high - low) / 2 to avoid overflow.",
      probes=[("Boundaries and termination", "How would you change it to find the first occurrence of a repeated value?")],
      mis=[("works on any array|does not need to be sorted|doesn't need to be sorted", "Binary search only works when the data is sorted.")]),
    q("swe-t-sorting", "swe", T, 2,
      "Compare merge sort and quick sort. Which would you use, and when?",
      [("Divide and conquer", "divide and conquer|split|partition|merge the halves|recursive"),
       ("Average time", "o(n log n)|n log n"),
       ("Quick sort worst case", "o(n^2)|n^2|n squared|worst case|bad pivot|already sorted"),
       ("Extra memory", "extra memory|extra space|o(n) space|in place|in-place"),
       ("Stability", "stable|stability|equal elements|relative order")],
      ["How does each one split the work?", "What can go wrong with a bad pivot?"],
      "Both use divide and conquer. Merge sort splits the array, sorts both halves recursively and merges them: always O(n log n), stable, "
      "but needs O(n) extra memory. Quick sort picks a pivot and partitions in place: O(n log n) on average and fast in practice, but the worst "
      "case is O(n^2) with a bad pivot, for example on already sorted input, and it is not stable. Use merge sort for stability or linked lists; "
      "use quick sort with a random pivot for in-memory arrays.",
      probes=[("Stability", "Why does stability matter when you sort records by a second key?")]),
    q("swe-t-bfs-dfs", "swe", T, 2,
      "Explain BFS and DFS on a graph. When would you use each?",
      [("BFS uses a queue", "bfs|breadth first|breadth-first|queue|level by level|level order"),
       ("DFS uses a stack or recursion", "dfs|depth first|depth-first|stack|recursion|recursive|backtrack"),
       ("Shortest path in unweighted graphs", "shortest path|fewest edges|unweighted"),
       ("Visited set", "visited|mark|cycle|infinite loop"),
       ("Complexity", "o(v + e)|o(v+e)|vertices and edges|v + e")],
      ["Which data structure does each one use?", "What happens on a graph with cycles?"],
      "BFS (breadth first) explores level by level with a queue, so it finds the shortest path, meaning fewest edges, in an unweighted graph. "
      "DFS (depth first) goes deep using a stack or recursion and backtracks; it suits cycle detection, topological sort and exploring all paths. "
      "Both keep a visited set so cycles don't cause an infinite loop, and both run in O(V + E) for vertices and edges.",
      probes=[("Shortest path in unweighted graphs", "What would you use instead if the edges had weights?")]),
    q("swe-t-dynamic-programming", "swe", T, 2,
      "What is dynamic programming? Explain it with an example.",
      [("Overlapping subproblems", "overlapping subproblem|same subproblem|repeated|recomputed"),
       ("Optimal substructure", "optimal substructure|built from smaller|smaller subproblem|subproblem"),
       ("Memoization or tabulation", "memoiz|memoris|memois|tabulation|bottom up|top down|table|cache the result"),
       ("Concrete example", "fibonacci|knapsack|coin change|longest common|climbing stairs|edit distance"),
       ("Complexity gain", "exponential|polynomial|o(n)|o(2^n)|time and space")],
      ["What happens if you compute Fibonacci with plain recursion?", "How can you avoid solving the same subproblem twice?"],
      "Dynamic programming solves problems with overlapping subproblems and optimal substructure: the answer is built from smaller subproblem "
      "answers. Plain recursive Fibonacci recomputes the same values and is exponential, O(2^n). With memoization (top down) or tabulation "
      "(bottom up) each subproblem is solved once and stored in a table, giving O(n) time; the trade-off is extra space.",
      probes=[("Optimal substructure", "How do you decide what the state of the table should be?")]),
    q("swe-t-recursion", "swe", T, 1,
      "What is recursion? What can go wrong, and how do you avoid it?",
      [("Base case", "base case|stopping condition|terminat"),
       ("Smaller subproblem", "calls itself|smaller|subproblem|reduce"),
       ("Call stack", "call stack|stack frame|stack memory"),
       ("Stack overflow", "stack overflow|too deep|infinite recursion|recursion limit"),
       ("Iterative alternative", "iterative|loop|tail recursion|explicit stack|memoiz")],
      ["Every recursive function needs a way to stop. What is it called?", "Where are the pending calls stored?"],
      "A recursive function calls itself on a smaller subproblem until it reaches a base case. Each call adds a stack frame to the call stack, "
      "so a missing base case gives infinite recursion, and very deep input can cause a stack overflow. Avoid it with a correct base case, "
      "an iterative loop or an explicit stack, tail recursion where the language optimises it, or memoization for repeated calls.",
      probes=[("Iterative alternative", "How would you rewrite a recursive tree traversal without recursion?")]),
    q("swe-t-heap-top-k", "swe", T, 2,
      "How would you find the k largest numbers in a very large list? Compare approaches.",
      [("Sort everything", "sort|o(n log n)"),
       ("Min-heap of size k", "min heap|min-heap|heap of size k|priority queue"),
       ("Heap complexity", "o(n log k)|n log k"),
       ("Quickselect", "quickselect|quick select|partition|o(n) average"),
       ("Streaming or memory", "stream|memory|does not fit|doesn't fit|one pass")],
      ["The simplest idea is to sort. What does that cost?", "Can you keep only k items at a time?"],
      "Sorting everything works but costs O(n log n). Better, keep a min-heap of size k (a priority queue): for each number, if it beats the "
      "smallest in the heap, replace it. That is O(n log k) time and O(k) memory, and works in one pass over a stream that does not fit in memory. "
      "Quickselect partitions around a pivot for O(n) average time but needs all the data in memory.",
      probes=[("Streaming or memory", "The numbers arrive as an endless stream. Which approach still works?")]),
]

OOP = [
    q("swe-t-oop-pillars", "swe", T, 1,
      "Explain the four pillars of object-oriented programming with an example.",
      [("Encapsulation", "encapsulat|hide the data|private field|getter|setter|data hiding"),
       ("Abstraction", "abstraction|abstract|hide the detail|hiding complexity|interface"),
       ("Inheritance", "inherit|subclass|child class|parent class|base class|extends|is-a"),
       ("Polymorphism", "polymorphism|polymorphic|same method|override|overload|many forms"),
       ("Concrete example", "example|bank account|shape|animal|vehicle|employee")],
      ["Name all four, then show them on one small example.", "Try a Shape or BankAccount class."],
      "Encapsulation keeps data and the methods that change it together and hides the data behind private fields, as in a BankAccount whose "
      "balance changes only through deposit and withdraw. Abstraction exposes what an object does while hiding the detail of how. "
      "Inheritance lets a child class reuse a parent class, for example SavingsAccount extends Account (an is-a relationship). "
      "Polymorphism means one call works in many forms: shape.area() runs the right override for a Circle or a Square.",
      probes=[("Abstraction", "How is abstraction different from encapsulation?")]),
    q("swe-t-abstract-interface", "swe", T, 2,
      "What is the difference between an abstract class and an interface? When would you use each?",
      [("Abstract class can hold state and code", "abstract class|shared code|common code|fields|state|constructor|partial implementation"),
       ("Interface is a contract", "interface|contract|capability|can-do|method signature"),
       ("Multiple inheritance", "multiple interfaces|implement several|implement many|only one class|single inheritance|extend one"),
       ("When to choose which", "related classes|unrelated classes|choose|prefer|use an interface when|use an abstract class when")],
      ["Think about what each one is allowed to contain.", "How many of each can one class extend or implement?"],
      "An abstract class is a partial implementation: it can hold state, fields, a constructor and shared code for related classes, but a class "
      "can extend only one (single inheritance in Java or C#). An interface is a contract of method signatures describing a capability; a class "
      "can implement several. Use an abstract class when related classes share common code, and an interface when unrelated classes need the "
      "same capability, such as Comparable.",
      alts=["Mentioning that modern Java interfaces can have default methods is a good nuance."]),
    q("swe-t-overload-override", "swe", T, 1,
      "What is the difference between method overloading and method overriding?",
      [("Overloading", "overload|same name different parameters|different signature|different arguments"),
       ("Overriding", "overrid|subclass|child class|redefine|same signature"),
       ("Compile time vs run time", "compile time|compile-time|static|run time|runtime|dynamic dispatch|late binding"),
       ("Example", "example|add(int|print|area|speak|sound")],
      ["Which one happens inside one class, and which needs a subclass?", "When is the method to call decided for each?"],
      "Overloading means the same name with different parameters in one class, like add(int, int) and add(double, double); the compiler "
      "picks the version at compile time. Overriding means a subclass redefines a parent method with the same signature, like Dog overriding "
      "speak(); the version is chosen at run time through dynamic dispatch, which is runtime polymorphism.",
      probes=[("Compile time vs run time", "If a Dog is stored in an Animal variable, whose speak() runs, and why?")]),
    q("swe-t-solid", "swe", T, 3,
      "Explain the SOLID principles. Pick one and show how breaking it causes problems.",
      [("Single responsibility", "single responsibility|one reason to change|one responsibility"),
       ("Open/closed", "open closed|open/closed|open for extension|closed for modification"),
       ("Liskov substitution", "liskov|substitut|subtype"),
       ("Interface segregation", "interface segregation|small interfaces|focused interfaces|fat interface"),
       ("Dependency inversion", "dependency inversion|depend on abstraction|dependency injection|inject")],
      ["Go letter by letter: S, O, L, I, D.", "Pick a class you know that does too much."],
      "Single responsibility: a class has one reason to change. Open/closed: open for extension, closed for modification. Liskov substitution: "
      "a subtype must work wherever its parent is expected. Interface segregation: prefer small focused interfaces over a fat interface. "
      "Dependency inversion: depend on abstractions, usually through dependency injection. Breaking single responsibility, for example a "
      "ReportService that also formats emails and saves files, means any change risks breaking unrelated features and makes testing hard.",
      probes=[("Liskov substitution", "Why is Square extending Rectangle a classic Liskov problem?")]),
]

DBMS = [
    q("swe-t-normalization", "swe", T, 2,
      "What is database normalization? Explain 1NF, 2NF and 3NF, and when you might denormalize.",
      [("Purpose: remove redundancy", "redundan|duplicate data|anomal|update anomaly|consistency"),
       ("First normal form", "1nf|first normal form|atomic|single value|repeating group"),
       ("Second normal form", "2nf|second normal form|partial dependency|whole key|composite key"),
       ("Third normal form", "3nf|third normal form|transitive dependency|non-key"),
       ("Denormalization trade-off", "denormaliz|denormalis|join|read performance|faster reads|reporting")],
      ["Start with the problem: what goes wrong when data is duplicated?", "Go one normal form at a time."],
      "Normalization organises tables to remove redundancy and update anomalies, so each fact is stored once. 1NF: every column holds an "
      "atomic single value with no repeating group. 2NF: no partial dependency, so every non-key column depends on the whole composite key. "
      "3NF: no transitive dependency, so non-key columns depend only on the key. You might denormalize a reporting table to avoid expensive "
      "joins and get faster reads, accepting duplicate data you must keep in sync.",
      probes=[("Second normal form", "Give a table that is in 1NF but not 2NF.")]),
    q("swe-t-acid", "swe", T, 1,
      "What are ACID properties of a database transaction? Explain each with a bank transfer example.",
      [("Atomicity", "atomic|all or nothing|roll back|rollback"),
       ("Consistency", "consisten|constraint|valid state|rules"),
       ("Isolation", "isolat|concurrent|at the same time|interfere"),
       ("Durability", "durab|commit|survive|crash|power failure|written to disk"),
       ("Transfer example", "transfer|debit|credit|account|balance")],
      ["Imagine moving money from account A to account B.", "What if the system crashes halfway?"],
      "In a transfer that does a debit from account A and a credit to account B: atomicity means all or nothing, so a failure halfway rolls back "
      "the debit. Consistency means the transaction keeps constraints valid, such as no negative balance. Isolation means concurrent transfers "
      "don't interfere with each other. Durability means once you commit, the result survives a crash or power failure.",
      probes=[("Isolation", "Two transfers read the same balance at the same time. What can go wrong?")]),
    q("swe-t-sql-nosql", "swe", T, 2,
      "When would you choose a SQL database over a NoSQL database, and vice versa?",
      [("Relational schema and joins", "schema|relational|tables|join|relationship"),
       ("Transactions and consistency", "transaction|acid|strong consisten|consistency"),
       ("Flexible data model", "flexible|schemaless|document|key-value|json|unstructured"),
       ("Horizontal scale", "horizontal|scale out|shard|distributed|high write"),
       ("Choosing by access pattern", "access pattern|query pattern|use case|depends|choose")],
      ["Think about the shape of the data and how you will query it.", "What do you give up for easy horizontal scale?"],
      "Choose SQL when data is relational with a clear schema, you need joins across relationships, and you need ACID transactions and strong "
      "consistency, as in payments or orders. Choose NoSQL, such as a document or key-value store, for a flexible data model like JSON events, "
      "very high write volume or easy horizontal scale out with sharding, often accepting weaker consistency. Decide from the access pattern; "
      "many systems use both.",
      mis=[("nosql is always faster|sql cannot scale|sql doesn't scale", "Neither is always faster; SQL databases scale well for most products, and NoSQL trades features for specific access patterns.")]),
    q("swe-t-sql-joins", "swe", T, 1,
      "Explain the different types of SQL joins with an example.",
      [("Inner join", "inner join|only matching|match in both"),
       ("Left join", "left join|left outer|all rows from the left|null"),
       ("Right or full join", "right join|full join|full outer|all rows from both"),
       ("Join condition", "join on|joined on|join key|foreign key|matching column|customer_id"),
       ("Example tables", "customers|orders|employees|departments|students")],
      ["Use two small tables, for example customers and orders.", "What happens to a customer with no orders?"],
      "With customers and orders joined on customer_id (a foreign key): an inner join returns only matching rows in both tables. A left join "
      "keeps all rows from the left table, customers, with NULL order columns where there is no match. A right join does the opposite, and a "
      "full outer join keeps all rows from both tables. A cross join pairs every row with every row.",
      probes=[("Left join", "How would you find customers who have never placed an order?")]),
    q("swe-t-isolation-levels", "swe", T, 3,
      "Explain transaction isolation levels and the anomalies each one prevents.",
      [("Dirty read", "dirty read|uncommitted"),
       ("Non-repeatable read", "non-repeatable|nonrepeatable|read twice|different value"),
       ("Phantom read", "phantom|new rows|range"),
       ("Isolation levels", "read committed|repeatable read|serializable|read uncommitted|snapshot"),
       ("Performance trade-off", "lock|performance|throughput|concurrency|slower|trade-off|tradeoff")],
      ["Name the anomalies first, then the levels that stop them.", "What does stronger isolation cost?"],
      "A dirty read sees another transaction's uncommitted data. A non-repeatable read gets a different value when it reads the same row twice. "
      "A phantom read sees new rows appear in a range query. Read uncommitted allows all three; read committed stops dirty reads; repeatable "
      "read also stops non-repeatable reads; serializable stops phantoms too. Stronger levels use more locks or snapshot checks, so they reduce "
      "concurrency and throughput: the trade-off is correctness against performance.",
      probes=[("Performance trade-off", "Which level would you pick for a ticket-booking system, and why?")]),
]

OS = [
    q("swe-t-deadlock", "swe", T, 2,
      "What is a deadlock? What conditions cause it, and how can you prevent it?",
      [("Definition", "waiting for each other|wait forever|circular|stuck|each holds"),
       ("Mutual exclusion", "mutual exclusion|exclusive|one at a time"),
       ("Hold and wait", "hold and wait|holding|while waiting"),
       ("No preemption", "no preemption|cannot be taken|can't be taken|forcibly"),
       ("Circular wait and prevention", "circular wait|lock order|same order|ordering|timeout|banker")],
      ["Picture two threads and two locks.", "There are four conditions; break any one."],
      "A deadlock is when processes wait forever because each holds a resource the other needs. It needs all four conditions: mutual exclusion "
      "(one at a time), hold and wait (holding one while waiting for another), no preemption (resources cannot be taken away) and circular wait. "
      "Prevent it by breaking one condition: acquire locks in the same global order, use a timeout and retry, or request everything at once; "
      "the banker's algorithm avoids unsafe states.",
      probes=[("Circular wait and prevention", "Two threads transfer money between the same two accounts in opposite directions. How do you avoid a deadlock?")]),
    q("swe-t-virtual-memory", "swe", T, 2,
      "Explain virtual memory and paging. What is a page fault?",
      [("Virtual address space", "virtual address|own address space|illusion|virtual memory"),
       ("Pages and frames", "page|frame|fixed size|page table"),
       ("Address translation", "translat|mmu|tlb|map"),
       ("Page fault", "page fault|not in memory|load from disk|swap"),
       ("Thrashing or cost", "thrash|slow|disk access|replacement|lru")],
      ["Each process thinks it has its own memory. How?", "What happens when a needed page isn't in RAM?"],
      "Virtual memory gives each process its own virtual address space, larger than physical RAM. Memory is split into fixed-size pages, mapped "
      "to physical frames by a page table; the MMU does the address translation and the TLB caches recent mappings. A page fault happens when a "
      "page is not in memory: the OS loads it from disk or swap, evicting another page with a replacement policy such as LRU. Too many faults "
      "cause thrashing, where the system is slow because it spends its time on disk access.",
      probes=[("Address translation", "Why does a TLB make such a big difference?")]),
    q("swe-t-mutex-semaphore", "swe", T, 2,
      "What is the difference between a mutex and a semaphore?",
      [("Mutex: one owner", "mutex|one thread|single owner|lock and unlock|ownership"),
       ("Semaphore: a counter", "semaphore|counter|count|n threads|permits"),
       ("Binary vs counting", "binary semaphore|counting semaphore"),
       ("Use cases", "critical section|connection pool|limit|producer|consumer|signal")],
      ["Which one has an owner?", "How would you allow at most five threads into a section?"],
      "A mutex is a lock with a single owner: only one thread enters the critical section, and the thread that locks it must unlock it. "
      "A semaphore is a counter of permits that lets up to N threads in; wait decrements the count and signal increments it, and any thread can "
      "signal. A binary semaphore looks like a mutex but has no ownership; a counting semaphore suits limits such as a connection pool of five, "
      "or producer and consumer signalling.",
      mis=[("a mutex and a binary semaphore are exactly the same|mutex is the same as a binary semaphore",
            "A binary semaphore has no owner, so any thread may signal it; a mutex must be released by the thread that locked it.")]),
    q("swe-t-cpu-scheduling", "swe", T, 1,
      "Explain common CPU scheduling algorithms and their trade-offs.",
      [("First come first served", "fcfs|first come|first-come|arrival order"),
       ("Shortest job first", "sjf|shortest job|shortest remaining"),
       ("Round robin", "round robin|time slice|time quantum"),
       ("Priority scheduling", "priority"),
       ("Trade-offs: waiting time and starvation", "starvation|waiting time|convoy|aging|response time|fair")],
      ["Start with the simplest: run jobs in arrival order.", "Which algorithm could leave a job waiting forever?"],
      "First come first served runs jobs in arrival order; it is simple but one long job makes short ones wait, the convoy effect. Shortest job "
      "first gives the lowest average waiting time but needs run-time estimates and can cause starvation. Round robin gives each job a time slice "
      "(time quantum), which is fair with good response time but adds context switches. Priority scheduling runs important jobs first and uses "
      "aging to prevent starvation.",
      probes=[("Round robin", "What happens if the time quantum is very small, or very large?")]),
]

NETWORKS = [
    q("swe-t-url-to-page", "swe", T, 2,
      "What happens, step by step, when you type a URL into a browser and press Enter?",
      [("DNS lookup", "dns|domain name|ip address|resolve"),
       ("TCP connection", "tcp|handshake|syn|connection"),
       ("TLS for HTTPS", "tls|ssl|https|certificate|encrypt"),
       ("HTTP request and response", "http request|get request|response|status code|server responds"),
       ("Rendering the page", "render|html|css|javascript|dom|parse")],
      ["Start with turning the name into an address.", "What has to happen before the browser can send the request?"],
      "The browser checks its cache, then a DNS lookup resolves the domain name to an IP address. It opens a TCP connection with a handshake "
      "(SYN, SYN-ACK, ACK), and for HTTPS a TLS handshake checks the certificate and sets up encryption. It sends an HTTP GET request; the "
      "server responds with a status code and HTML. The browser parses the HTML into the DOM, fetches CSS, JavaScript and images, and renders "
      "the page.",
      probes=[("DNS lookup", "Where can the DNS answer be cached along the way?")]),
    q("swe-t-tcp-udp", "swe", T, 1,
      "What is the difference between TCP and UDP? Give a use case for each.",
      [("TCP is reliable and ordered", "reliable|guaranteed delivery|in order|ordered|retransmi|acknowledg"),
       ("TCP is connection-oriented", "connection-oriented|connection oriented|handshake"),
       ("UDP is connectionless and fast", "connectionless|no handshake|no guarantee|lower latency|faster|lightweight"),
       ("TCP use case", "web|http|email|file transfer|database"),
       ("UDP use case", "video call|streaming|gaming|game|voice|dns|live")],
      ["Which one guarantees delivery?", "Would you rather lose a frame or pause a video call?"],
      "TCP is connection-oriented with a handshake, reliable and ordered: it uses acknowledgements and retransmits lost packets, so it suits the "
      "web (HTTP), email, file transfer and databases. UDP is connectionless with no delivery or order guarantee, so it is lightweight with "
      "lower latency; it suits voice and video calls, live streaming, online gaming and DNS, where a late packet is useless anyway.",
      mis=[("udp is reliable|udp guarantees delivery", "UDP gives no delivery or ordering guarantee; the application must handle loss.")]),
    q("swe-t-https", "swe", T, 2,
      "How does HTTPS keep data secure? Explain the role of TLS and certificates.",
      [("Encryption", "encrypt|ciphertext|eavesdrop|confidential"),
       ("Certificate and identity", "certificate|certificate authority|ca|identity|authentic"),
       ("Key exchange", "key exchange|handshake|public key|private key|asymmetric"),
       ("Symmetric session key", "session key|symmetric|shared key"),
       ("Integrity", "integrity|tamper|modified|mac")],
      ["Two problems: who am I talking to, and can anyone read it?", "Why not use public-key encryption for everything?"],
      "HTTPS is HTTP over TLS. In the TLS handshake the server presents a certificate signed by a certificate authority, which proves its identity. "
      "The two sides use asymmetric public key cryptography for key exchange to agree on a symmetric session key, because symmetric encryption "
      "is much faster for bulk data. Traffic is then encrypted so eavesdroppers can't read it, and a MAC protects integrity so tampering is detected.",
      probes=[("Certificate and identity", "What stops an attacker from presenting their own certificate for your bank's domain?")]),
    q("swe-t-osi-model", "swe", T, 1,
      "Explain the layers of the OSI or TCP/IP model and give an example protocol at each.",
      [("Application layer", "application|http|dns|smtp|ftp"),
       ("Transport layer", "transport|tcp|udp|port"),
       ("Network layer", "network layer|ip|routing|router|ip address"),
       ("Data link and physical", "data link|ethernet|mac address|physical|wi-fi|wifi|switch"),
       ("Why layers help", "separat|independent|abstraction|encapsulat|header")],
      ["Go from the cable up to the browser, or the other way.", "Where do IP addresses live, and where do ports live?"],
      "The application layer has protocols such as HTTP, DNS and SMTP. The transport layer has TCP and UDP and uses ports. The network layer "
      "handles IP addresses and routing through routers. The data link layer uses Ethernet and MAC addresses through switches, and the physical "
      "layer is the cable or Wi-Fi signal. OSI adds presentation and session layers. Layers keep concerns separate: each one adds its own header "
      "by encapsulation and can change independently.",
      alts=["Describing the 4-layer TCP/IP model instead of 7-layer OSI is fine."]),
]

ALL = DSA + OOP + DBMS + OS + NETWORKS
