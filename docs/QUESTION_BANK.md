# NeuroCV question bank

Bank version 2026.12.2 · 161 original questions. Generated from `backend/neurocv/services/bank/` by `python -m neurocv.services.bank.catalogue` — don't edit by hand.

Each question also has expected concepts, two hints, a reference outline and follow-up probes (not listed here).

## Which roles use which questions

| Role | Technical | Design | Behavioral |
|---|---|---|---|
| Software Engineering | Software Engineering | Software Engineering + General (custom roles) | Behavioral (every role) |
| AI / ML | AI / ML | AI / ML + Data Science | Behavioral (every role) |
| Data Science | Data Science | Data Science + General (custom roles) | Behavioral (every role) |
| Product | Product | Product + General (custom roles) | Behavioral (every role) |
| Behavioral / HR | Behavioral / HR | Behavioral / HR + General (custom roles) | Behavioral (every role) |
| Custom role | General (custom roles) | General (custom roles) + Product | Behavioral (every role) |

## Software Engineering — technical (37)

| # | Level | Question |
|---|---|---|
| 1 | easier | What are ACID properties of a database transaction? Explain each with a bank transfer example. |
| 2 | easier | Compare arrays and linked lists. When would you choose each? |
| 3 | easier | You need to check whether an array contains duplicates. Describe two approaches and compare their complexity. |
| 4 | easier | How does binary search work, what does it need, and what is its time complexity? |
| 5 | easier | Explain common CPU scheduling algorithms and their trade-offs. |
| 6 | easier | Explain the difference between git merge and git rebase, and when each is appropriate. |
| 7 | easier | How does a hash map work, and what affects the performance of lookups? |
| 8 | easier | Explain the four pillars of object-oriented programming with an example. |
| 9 | easier | Explain the layers of the OSI or TCP/IP model and give an example protocol at each. |
| 10 | easier | What is the difference between method overloading and method overriding? |
| 11 | easier | Explain the difference between a process and a thread, and when you would use each. |
| 12 | easier | What is recursion? What can go wrong, and how do you avoid it? |
| 13 | easier | What is a database index, when does it help, and what does it cost? |
| 14 | easier | Explain the different types of SQL joins with an example. |
| 15 | easier | What is the difference between a stack and a queue? Give a real use for each. |
| 16 | easier | What is the difference between TCP and UDP? Give a use case for each. |
| 17 | standard | What is the difference between an abstract class and an interface? When would you use each? |
| 18 | standard | How would you paginate a large, frequently changing list in an API? |
| 19 | standard | Explain BFS and DFS on a graph. When would you use each? |
| 20 | standard | Where would you add caching in a web application, and how do you keep cached data correct? |
| 21 | standard | What is a deadlock? What conditions cause it, and how can you prevent it? |
| 22 | standard | What is dynamic programming? Explain it with an example. |
| 23 | standard | How would you find the k largest numbers in a very large list? Compare approaches. |
| 24 | standard | How does HTTPS keep data secure? Explain the role of TLS and certificates. |
| 25 | standard | What is the difference between a mutex and a semaphore? |
| 26 | standard | What is database normalization? Explain 1NF, 2NF and 3NF, and when you might denormalize. |
| 27 | standard | When would you prefer composition over inheritance? Give an example. |
| 28 | standard | What does idempotency mean for an HTTP API, and how would you make a payment-creation endpoint safe to retry? |
| 29 | standard | Compare merge sort and quick sort. Which would you use, and when? |
| 30 | standard | When would you choose a SQL database over a NoSQL database, and vice versa? |
| 31 | standard | How do you decide what to cover with unit, integration and end-to-end tests? |
| 32 | standard | What happens, step by step, when you type a URL into a browser and press Enter? |
| 33 | standard | Explain virtual memory and paging. What is a page fault? |
| 34 | harder | Two requests increment the same counter in a database at the same time and one update is lost. Why does this happen and how do you fix it? |
| 35 | harder | Explain transaction isolation levels and the anomalies each one prevents. |
| 36 | harder | A long-running service's memory grows steadily until it crashes. How would you investigate and fix it? |
| 37 | harder | Explain the SOLID principles. Pick one and show how breaking it causes problems. |

## Software Engineering — design (8)

| # | Level | Question |
|---|---|---|
| 1 | easier | Design the classes for a parking lot system (object-oriented design). |
| 2 | easier | Design a URL shortening service. |
| 3 | standard | Design a service where users upload and share large files. |
| 4 | standard | Design a notification service that sends email, SMS and push notifications. |
| 5 | standard | Design a rate limiter for a public API. |
| 6 | harder | Design a real-time chat system for small teams. |
| 7 | harder | Design the checkout and inventory system for a flash sale on an e-commerce site. |
| 8 | harder | Design a social media home feed. |

## AI / ML — technical (14)

| # | Level | Question |
|---|---|---|
| 1 | easier | What is k-fold cross-validation and when is it not appropriate as-is? |
| 2 | easier | How would you handle missing values and categorical features before training a model? |
| 3 | easier | Explain how gradient descent trains a model and what the learning rate controls. |
| 4 | easier | What is overfitting, how do you detect it and what can you do about it? |
| 5 | standard | Explain the bias-variance trade-off with an example. |
| 6 | standard | What is data leakage? Give two examples and explain how to prevent them. |
| 7 | standard | What are embeddings, and how would you use them to build semantic search? |
| 8 | standard | How would you evaluate an LLM-based feature that summarises support tickets? |
| 9 | standard | For a fraud-detection model where 1% of transactions are fraud, which evaluation metrics would you use and why? |
| 10 | standard | What is regularization? Compare L1 and L2 and explain when you would use each. |
| 11 | harder | Your neural network's training loss is not going down. How do you debug it? |
| 12 | harder | Your model performed well offline but degrades after deployment. What could cause this and how do you detect it? |
| 13 | harder | A retrieval-augmented (RAG) chatbot sometimes makes up answers. How would you find the cause and reduce it? |
| 14 | harder | Explain self-attention in a transformer at a level an engineer could implement. |

## AI / ML — design (6)

| # | Level | Question |
|---|---|---|
| 1 | standard | Design a content moderation system for user comments. |
| 2 | standard | Design a question-answering assistant over a company's internal documents. |
| 3 | standard | Design a recommendation system for an online learning platform. |
| 4 | harder | Design a real-time fraud detection system for card payments. |
| 5 | harder | Design a search ranking system for an e-commerce site. |
| 6 | harder | Design a pipeline that retrains and deploys a model weekly. |

## Data Science — technical (14)

| # | Level | Question |
|---|---|---|
| 1 | easier | You receive a messy dataset for analysis. What steps do you take before modelling or reporting? |
| 2 | easier | Ice-cream sales and drowning incidents are correlated. What would you tell a stakeholder who concludes one causes the other? |
| 3 | easier | What makes a business dashboard genuinely useful rather than just busy? |
| 4 | easier | How do you detect and handle outliers in a dataset? |
| 5 | easier | Explain what a p-value is, and one common way it is misinterpreted. |
| 6 | standard | How would you design and analyse an A/B test for a new checkout button? |
| 7 | standard | How do you interpret the coefficients of a linear regression, and what assumptions matter? |
| 8 | standard | A survey of app users says 90% love a feature. What biases might affect that number? |
| 9 | standard | How would you find each customer's most recent order using SQL? |
| 10 | standard | Explain SQL window functions. How would you compute a running total and rank customers by spend? |
| 11 | harder | Daily active users dropped 15% yesterday. How would you investigate? |
| 12 | harder | How do you decide the sample size and duration for an A/B test? |
| 13 | harder | A new treatment looks worse overall but better in every hospital. How can that happen, and what would you report? |
| 14 | harder | How would you forecast weekly sales for the next quarter? |

## Data Science — design (6)

| # | Level | Question |
|---|---|---|
| 1 | standard | Design an automated system that alerts when a key business metric behaves abnormally. |
| 2 | standard | Design a churn prediction solution that the customer success team will actually use. |
| 3 | standard | Design a customer segmentation that the marketing team can actually use. |
| 4 | standard | Design a daily metrics pipeline that feeds the company dashboard. |
| 5 | harder | Design a data warehouse schema for an e-commerce company's analytics. |
| 6 | harder | Design an experimentation platform for a product team. |

## Product — technical (13)

| # | Level | Question |
|---|---|---|
| 1 | easier | A competitor launches a feature your customers ask about. How do you respond? |
| 2 | easier | How would you plan and run user interviews to understand a problem? |
| 3 | easier | What is a minimum viable product, and how do you decide what goes into one? |
| 4 | easier | How would you validate that a problem is worth solving before building anything? |
| 5 | standard | Walk me through how you would plan the launch of a new feature. |
| 6 | standard | How would you define success metrics for a new in-app messaging feature? |
| 7 | standard | What is a north star metric? Propose one for a food delivery app and explain your choice. |
| 8 | standard | You have ten feature requests and capacity for three. How do you prioritise? |
| 9 | standard | What makes a good product requirements document? |
| 10 | standard | How do you build a roadmap that engineering, sales and leadership all trust? |
| 11 | harder | How would you decide the price of a new premium feature? |
| 12 | harder | Usage of a key feature fell after a redesign. How would you diagnose and respond? |
| 13 | harder | Engineering wants a quarter to address technical debt; sales wants new features. How do you decide? |

## Product — design (6)

| # | Level | Question |
|---|---|---|
| 1 | easier | Design a medication reminder app for elderly users. |
| 2 | easier | Design a solution to reduce no-shows at a clinic's appointments. |
| 3 | standard | Complaints about late deliveries on a food delivery app have doubled. Design a product response. |
| 4 | standard | Improve a video-calling product for users who are deaf or hard of hearing. |
| 5 | standard | Redesign the onboarding flow of a budgeting app where 60% of new users drop off. |
| 6 | harder | Design a two-sided marketplace connecting local tutors with students. |

## Behavioral / HR — technical (13)

| # | Level | Question |
|---|---|---|
| 1 | easier | How would you measure and improve employee engagement? |
| 2 | easier | What does an effective onboarding programme include for the first 90 days? |
| 3 | easier | How would you roll out a new hybrid-work policy? |
| 4 | easier | Why are structured interviews more reliable than unstructured ones? |
| 5 | standard | Attrition in one team doubled this year. How would you investigate? |
| 6 | standard | Two employees report a serious conflict with each other. How would you handle it? |
| 7 | standard | How would you improve a company's employer brand to attract better candidates? |
| 8 | standard | How would you evaluate whether a training programme was worth the investment? |
| 9 | standard | How would you design a fair performance review process? |
| 10 | standard | How would you build a diverse candidate pipeline for a hard-to-fill role? |
| 11 | harder | How would you approach setting a fair salary band for a new role? |
| 12 | harder | An employee reports harassment by their manager. How would you handle the investigation? |
| 13 | harder | Leadership has decided on layoffs. How would you plan and communicate them? |

## Behavioral / HR — design (6)

| # | Level | Question |
|---|---|---|
| 1 | easier | Design a mentorship programme for junior employees. |
| 2 | standard | Design a career progression framework for an engineering team. |
| 3 | standard | Design an exit interview and retention feedback process that leads to real changes. |
| 4 | standard | Design an end-to-end hiring process for a fast-growing startup. |
| 5 | standard | Design initiatives to build culture in a fully remote company. |
| 6 | harder | Design an employee wellbeing programme with a limited budget. |

## General (custom roles) — technical (13)

| # | Level | Question |
|---|---|---|
| 1 | easier | How do you turn feedback into concrete improvement? |
| 2 | easier | How do you learn a new tool or skill quickly when a project needs it? |
| 3 | easier | You have more tasks than time this week. How do you decide what to do first? |
| 4 | easier | Walk me through how you approach a problem you have never seen before. |
| 5 | easier | How do you make sure your work is high quality before you hand it over? |
| 6 | standard | Describe how you would use data to make a decision at work. |
| 7 | standard | How do you estimate how long a piece of work will take, and what do you do when the estimate is wrong? |
| 8 | standard | How would you explain a complex topic from your field to someone without that background? |
| 9 | standard | Pick a process you think could be improved. How would you go about improving it? |
| 10 | standard | How would you choose between two tools or approaches for a task? |
| 11 | harder | Your manager gives you a vague goal like 'improve customer satisfaction'. How do you turn it into a plan? |
| 12 | harder | You disagree with your manager's chosen approach. What do you do? |
| 13 | harder | How do you identify and manage risks in a project? |

## General (custom roles) — design (7)

| # | Level | Question |
|---|---|---|
| 1 | easier | Design the plan for a 200-person community event with a small budget. |
| 2 | easier | Design a simple system to help students plan their exam preparation. |
| 3 | easier | Design an initiative to reduce waste in a shared office. |
| 4 | standard | Design a system for a team to share knowledge so new members ramp up faster. |
| 5 | standard | Design an improvement to a service you use often that frustrates you. |
| 6 | standard | Design a simple way for a non-profit to coordinate volunteer shifts. |
| 7 | harder | Design a weekly reporting process that leadership actually reads. |

## Behavioral (every role) — behavioral (18)

| # | Level | Question |
|---|---|---|
| 1 | easier | Tell me about a time you disagreed with a teammate. How did you handle it? |
| 2 | easier | Tell me about a time you had to deliver under a tight deadline. |
| 3 | easier | Describe a time you failed or made a mistake. What did you do next? |
| 4 | easier | Tell me about a time you received critical feedback. How did you respond? |
| 5 | easier | Tell me about a time you had to learn something new quickly. |
| 6 | easier | Tell me about a time you had to juggle several priorities at once. How did you decide what to do first? |
| 7 | easier | Tell me about a project you are proud of. What was your specific contribution? |
| 8 | easier | Tell me about a time you helped a teammate who was struggling. |
| 9 | standard | Describe a situation where requirements were unclear. How did you move forward? |
| 10 | standard | Tell me about a time you had to adapt to a significant change at work or school. |
| 11 | standard | Tell me about a time you worked with people from another team or background to get something done. |
| 12 | standard | Tell me about a time you went beyond what was expected to help a customer or user. |
| 13 | standard | Tell me about working with a difficult stakeholder or customer. |
| 14 | standard | Tell me about a time you improved how something was done. |
| 15 | standard | Describe a time you led a group or took initiative without being asked. |
| 16 | standard | Describe a time you persuaded someone to change their mind. |
| 17 | harder | Describe a time you faced an ethical dilemma or were asked to cut a corner. |
| 18 | harder | Describe a decision you had to make without having all the information you wanted. |
