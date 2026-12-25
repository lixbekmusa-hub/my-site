export interface DevopsCommand {
  id: string;
  title: string;
  command: string;
  whatItDoes: string;
  expectedOutput: string;
  tip: string;
}

export interface DevopsMistake {
  id: string;
  symptom: string;
  cause: string;
  howToFind: string;
  fix: string;
}

export interface DevopsQuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface DevopsSource {
  title: string;
  url: string;
  domain: string;
  status: string;
}

export interface DevopsConceptCard {
  title: string;
  subtitle: string;
  body: string;
  benefit: string;
}

export type DevopsVariant = 'git' | 'docker' | 'k8s' | 'cicd';

export interface DevopsLessonContent {
  meta: {
    id: string;
    number: string;
    title: string;
    category: 'DevOps';
    level: 'С нуля' | 'Средний';
    duration: string;
    summary: string;
    tags: string[];
  };
  plainIntro: string[];
  analogyTitle: string;
  analogyText: string;
  conceptsTitle: string;
  concepts: DevopsConceptCard[];
  commands: DevopsCommand[];
  mistakes: DevopsMistake[];
  lab: {
    title: string;
    scenario: string;
    steps: string[];
    solutionTitle: string;
    solutionCommands: string;
    solutionNotes: string;
  };
  quiz: DevopsQuizQuestion[];
  sources: DevopsSource[];
}

export const DEVOPS_GIT_META = {
  id: 'lesson-devops-git',
  number: '01',
  title: 'Git для командной работы и портфолио',
  category: 'DevOps' as const,
  level: 'С нуля' as const,
  duration: '20–25 мин',
  summary:
    'Как вести историю кода, работать с ветками без страха сломать main, правильно настраивать .gitignore для секретов и оформлять проекты так, чтобы их хотелось показать работодателю.',
  tags: ['Git', 'GitHub', 'Branch', 'Commit', '.gitignore', 'PR'],
};

export const DEVOPS_DOCKER_META = {
  id: 'lesson-devops-docker',
  number: '02',
  title: 'Docker: образы, контейнеры, сети и compose.yaml',
  category: 'DevOps' as const,
  level: 'С нуля' as const,
  duration: '25–30 мин',
  summary:
    'Упаковка приложения вместе с окружением: Dockerfile, слои и кэш, запуск от непривилегированного пользователя, тома для данных и стек из нескольких сервисов через docker compose up -d.',
  tags: ['Docker', 'Dockerfile', 'Compose', 'Volumes', 'Сети', 'Контейнеры'],
};

export const DEVOPS_K8S_META = {
  id: 'lesson-devops-k8s',
  number: '03',
  title: 'Kubernetes: Pod, Deployment, Service и NetworkPolicy',
  category: 'DevOps' as const,
  level: 'Средний' as const,
  duration: '25–30 мин',
  summary:
    'Базовая архитектура оркестратора: как Pod, Deployment и Service работают вместе, как проверять сбои через kubectl describe/logs и зачем нужны NetworkPolicy (с обязательной поддержкой CNI).',
  tags: ['Kubernetes', 'kubectl', 'Pod', 'Deployment', 'Service', 'NetworkPolicy'],
};

export const DEVOPS_CICD_META = {
  id: 'lesson-devops-cicd',
  number: '04',
  title: 'Автоматизация и CI/CD (GitHub Actions)',
  category: 'DevOps' as const,
  level: 'Средний' as const,
  duration: '20–25 мин',
  summary:
    'Как автоматически прогонять проверку кода, тесты и сборку на каждый push/PR в GitHub Actions, безопасно хранить ключи в Secrets и выкатывать сайт на Cloudflare Pages.',
  tags: ['CI/CD', 'GitHub Actions', 'YAML', 'Тесты', 'Деплой', 'Secrets'],
};

export const DEVOPS_LESSONS: Record<DevopsVariant, DevopsLessonContent> = {
  git: {
    meta: DEVOPS_GIT_META,
    plainIntro: [
      'Git — это «машина времени» для файлов проекта. Вместо папок project_v1, project_final и project_final_REAL вы сохраняете осмысленные снимки (коммиты) и в любой момент можете посмотреть, кто, когда и зачем изменил каждую строку.',
      'Ветвление позволяет безопасно экспериментировать: новая функция живёт в отдельной ветке feature/..., а ветка main всегда остаётся рабочей.',
      'Для портфолио на GitHub аккуратные коммиты, чистый .gitignore (без .env и .venv) и понятный README.md работают сильнее, чем десяток «сырых» архивов.',
    ],
    analogyTitle: 'Пример из жизни: сохранения в игре',
    analogyText:
      'git add кладёт нужные изменения на «стол для упаковки», git commit делает точку сохранения с подписью, а ветка — альтернативное прохождение, в котором можно смело проверять гипотезы, не ломая основной прогресс.',
    conceptsTitle: 'Четыре главные зоны Git',
    concepts: [
      {
        title: 'Рабочая папка (Working Tree)',
        subtitle: 'То, что вы прямо сейчас редактируете',
        body: 'Обычные файлы на диске. Git сравнивает их с последним коммитом и показывает отличия (git diff).',
        benefit: 'Всегда видно, что поменялось до сохранения.',
      },
      {
        title: 'Индекс (Staging Area)',
        subtitle: 'Черновик будущего коммита',
        body: 'Команда git add добавляет сюда только те файлы, которые относятся к одной логической задаче.',
        benefit: 'Чистые, понятные коммиты вместо «всё подряд».',
      },
      {
        title: 'Ветка (Branch)',
        subtitle: 'Изолированная линия разработки',
        body: 'Создаётся мгновенно (git switch -c feat/login). После проверки вливается в main через Pull Request.',
        benefit: 'Основной код всегда готов к запуску.',
      },
      {
        title: '.gitignore',
        subtitle: 'Защита от мусора и утечек',
        body: 'Список файлов, которые Git никогда не добавит в историю: .env, .venv/, node_modules/, dist/, *.db.',
        benefit: 'Секреты не утекают в публичный репозиторий.',
      },
    ],
    commands: [
      {
        id: 'git-init',
        title: 'Создание репозитория, .gitignore и первый коммит',
        command: `mkdir -p ~/labs/netguard-demo && cd ~/labs/netguard-demo
git init -b main
cat << 'EOF' > .gitignore
.env
.venv/
__pycache__/
*.db
EOF
echo "# NetGuard Demo" > README.md
git status
git add .gitignore README.md
git commit -m "chore: init repo with gitignore and README"`,
        whatItDoes:
          'Инициализирует Git-репозиторий с основной веткой main, сразу создаёт защитный .gitignore и делает первый чистый коммит.',
        expectedOutput: `[main (root-commit) a1b2c3d] chore: init repo with gitignore and README
 2 files changed, 5 insertions(+)`,
        tip: 'Создавайте .gitignore ДО первого git add . — так секреты и временные файлы гарантированно не попадут в историю.',
      },
      {
        id: 'git-branch',
        title: 'Работа в отдельной ветке и просмотр истории',
        command: `git switch -c feat/healthcheck
echo "print('ok')" > check.py
git diff
git add check.py
git commit -m "feat: add simple healthcheck script"
git log --oneline --graph --decorate -n 5`,
        whatItDoes:
          'Создаёт и переключается на ветку feat/healthcheck, фиксирует изменение и рисует компактное дерево коммитов.',
        expectedOutput: `* f7e8d9c (HEAD -> feat/healthcheck) feat: add simple healthcheck script
* a1b2c3d (main) chore: init repo with gitignore and README`,
        tip: 'Короткие понятные сообщения коммитов (feat:, fix:, docs:, chore:) сразу показывают проверяющему инженерную культуру.',
      },
      {
        id: 'git-safe-undo',
        title: 'Безопасная отмена опубликованного коммита (git revert)',
        command: `git switch main
git merge --no-ff feat/healthcheck
git revert HEAD`,
        whatItDoes:
          'Вливает ветку в main, а затем показывает, как отменить последний коммит новым обратным коммитом, не переписывая общую историю.',
        expectedOutput: `[main 99aa11b] Revert "Merge branch 'feat/healthcheck'"
 1 file changed, 1 deletion(-)`,
        tip: 'На общей ветке main используйте git revert вместо опасного git push --force.',
      },
    ],
    mistakes: [
      {
        id: 'git-m-1',
        symptom: 'Файл .env попал в коммит, даже после добавления его в .gitignore.',
        cause: 'Git отслеживает файлы, которые были добавлены раньше — .gitignore действует только на неотслеживаемые.',
        howToFind: 'Выполните git ls-files .env.',
        fix: 'Отзовите все секреты из .env, уберите файл из индекса git rm --cached .env и сделайте коммит.',
      },
      {
        id: 'git-m-2',
        symptom: 'Коммиты с названием «fix», «123», «asdf» — невозможно понять, что менялось.',
        cause: 'Отсутствие привычки делать маленькие логические коммиты.',
        howToFind: 'Посмотрите git log --oneline -n 10.',
        fix: 'Формулируйте коммит как ответ на вопрос «что изменит это действие?» (например, fix: handle SSH timeout).',
      },
      {
        id: 'git-m-3',
        symptom: 'В репозиторий загружены node_modules/ или .venv/ (тысячи лишних файлов).',
        cause: 'Выполнили git add . без .gitignore.',
        howToFind: 'Проверьте размер папки и git status.',
        fix: 'Пропишите каталоги в .gitignore и удалите их из индекса командой git rm -r --cached .venv node_modules.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: подготовка учебного репозитория к публикации',
      scenario:
        'Создайте локальный Git-репозиторий, смоделируйте защищённую работу с .env и отдельную ветку для новой функции.',
      steps: [
        'Инициализируйте репозиторий с веткой main и создайте .gitignore (.env, .venv/, *.db).',
        'Создайте тестовый .env с фейковой строкой TOKEN=demo_only и убедитесь через git status, что Git его игнорирует.',
        'Создайте ветку feat/config, добавьте файл config.example.json (без секретов) и сделайте коммит.',
        'Переключитесь в main, влейте ветку и проверьте граф git log --oneline --graph.',
      ],
      solutionTitle: 'Эталонный набор команд',
      solutionCommands: `git init -b main
printf ".env\\n.venv/\\n*.db\\n" > .gitignore
echo "TOKEN=demo_only" > .env
git status
git add .gitignore && git commit -m "chore: add gitignore"
git switch -c feat/config
echo '{"subnet":"192.168.10.0/24"}' > config.example.json
git add config.example.json && git commit -m "feat: add example config"
git switch main && git merge --no-ff feat/config
git log --oneline --graph -n 5`,
      solutionNotes:
        'Хорошая практика: вместо реального .env всегда кладите в Git файл .env.example с пустыми шаблонами переменных.',
    },
    quiz: [
      {
        id: 1,
        question: 'Какая команда безопасно отменяет уже опубликованный коммит в общей ветке main?',
        options: [
          'git push --force',
          'git revert <hash>',
          'rm -rf .git',
          'git reset --hard HEAD~5 && git push --force',
        ],
        correctIndex: 1,
        explanation:
          'git revert создаёт новый коммит с противоположными изменениями и не ломает историю у коллег.',
      },
      {
        id: 2,
        question: 'Что должно обязательно лежать в Git вместо настоящего файла .env?',
        options: ['.venv/', 'Скрытая копия .env.bak', '.env.example без реальных секретов', 'node_modules/'],
        correctIndex: 2,
        explanation:
          '.env.example показывает другим разработчикам, какие переменные нужны, но не раскрывает пароли и токены.',
      },
      {
        id: 3,
        question: 'Что произойдёт, если добавить уже отслеживаемый файл в .gitignore?',
        options: [
          'Git сам удалит его со всей истории',
          'Git продолжит отслеживать его до выполнения git rm --cached <файл>',
          'Репозиторий заблокируется',
          'Файл переименуется автоматически',
        ],
        correctIndex: 1,
        explanation:
          '.gitignore игнорирует только новые (untracked) файлы.',
      },
    ],
    sources: [
      {
        title: 'Pro Git Book (Official, бесплатная онлайн-книга)',
        url: 'https://git-scm.com/book/ru/v2',
        domain: 'git-scm.com',
        status: 'Открытая официальная книга на русском языке.',
      },
      {
        title: 'GitHub Docs — Pull Requests & .gitignore',
        url: 'https://docs.github.com/',
        domain: 'docs.github.com',
        status: 'Открытая официальная документация.',
      },
    ],
  },

  docker: {
    meta: DEVOPS_DOCKER_META,
    plainIntro: [
      'Docker решает классическую боль «у меня на компьютере работает, а на сервере нет». Он упаковывает приложение, нужную версию Python/Node/Go и все библиотеки в стандартный образ (image).',
      'Контейнер — это запущенный экземпляр образа: он стартует за доли секунды, изолирован от других программ и использует ядро хостовой ОС Linux (поэтому намного легче виртуальной машины).',
      'А файл compose.yaml позволяет описать сразу несколько сервисов, их сети, порты и постоянные тома (volumes), чтобы поднимать весь стек одной командой docker compose up -d.',
    ],
    analogyTitle: 'Пример из жизни: морской контейнер',
    analogyText:
      'Портовому крану всё равно, что внутри контейнера — кофе, мебель или электроника: размеры и крепления стандартные. Так же и серверу с Docker не важно, написан сервис на Python, Go или Node.js — он запускается одинаково.',
    conceptsTitle: 'Из чего состоит работа с Docker',
    concepts: [
      {
        title: 'Dockerfile',
        subtitle: 'Инструкция сборки образа',
        body: 'Пошаговый рецепт: базовый образ (FROM), копирование зависимостей (COPY), установка (RUN), запуск (CMD).',
        benefit: 'Кэш слоёв ускоряет повторные сборки.',
      },
      {
        title: 'Образ (Image) и Контейнер',
        subtitle: 'Шаблон против работающего процесса',
        body: 'Из одного образа можно поднять сколько угодно одинаковых контейнеров. Временные файлы внутри контейнера пропадают при пересоздании.',
        benefit: 'Предсказуемое и воспроизводимое окружение.',
      },
      {
        title: 'Volumes (Тома)',
        subtitle: 'Сохранение данных',
        body: 'Подключают постоянную папку или том к контейнеру, чтобы база SQLite/PostgreSQL не стиралась при обновлении.',
        benefit: 'Обновление кода без потери данных.',
      },
      {
        title: 'docker compose',
        subtitle: 'Стек из нескольких сервисов',
        body: 'В compose.yaml описывают сервисы, сети и переменные окружения. По умолчанию создаётся внутренняя сеть, где сервисы видят друг друга по имени.',
        benefit: 'Весь проект стартует командой docker compose up -d.',
      },
    ],
    commands: [
      {
        id: 'dk-dockerfile',
        title: 'Безопасный Dockerfile для Python-сервиса (без root)',
        command: `cat << 'EOF' > Dockerfile
FROM python:3.12-slim

WORKDIR /app
RUN useradd -r -s /usr/sbin/nologin appuser

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=appuser:appuser . .
USER appuser

EXPOSE 8000
CMD ["python3", "-m", "http.server", "8000", "--bind", "0.0.0.0"]
EOF
docker build -t netguard-lab:v1 .`,
        whatItDoes:
          'Сначала копирует только requirements.txt (чтобы кэшировать слои pip), создаёт непривилегированного пользователя appuser и собирает компактный образ на базе python:3.12-slim.',
        expectedOutput: `Successfully built ...
Successfully tagged netguard-lab:v1`,
        tip: 'Никогда не запускайте прикладные контейнеры от root, если это не требуется системной задачей — это базовое правило безопасности.',
      },
      {
        id: 'dk-run',
        title: 'Запуск, проверка логов и очистка контейнера',
        command: `docker run -d --name lab-web -p 127.0.0.1:8080:8000 netguard-lab:v1
docker ps
docker logs --tail 20 lab-web
docker rm -f lab-web`,
        whatItDoes:
          'Запускает контейнер в фоне, пробрасывает порт строго на 127.0.0.1:8080 (не открывая его в локальную сеть), показывает логи и аккуратно удаляет.',
        expectedOutput: `CONTAINER ID   IMAGE             STATUS         PORTS
8a4c2f91d3b1   netguard-lab:v1   Up 4 seconds   127.0.0.1:8080->8000/tcp`,
        tip: 'Привязка -p 127.0.0.1:8080:8000 намного безопаснее -p 8080:8000, потому что Docker умеет обходить правила UFW на открытых интерфейсах.',
      },
      {
        id: 'dk-compose',
        title: 'Запуск стека через compose.yaml',
        command: `cat << 'EOF' > compose.yaml
services:
  web:
    build: .
    ports:
      - "127.0.0.1:8080:8000"
    restart: unless-stopped
  cache:
    image: redis:7-alpine
EOF
docker compose up -d
docker compose ps
docker compose down`,
        whatItDoes:
          'Создаёт внутреннюю сеть, запускает оба сервиса в фоновом режиме (-d), позволяет смотреть их статус и останавливает стек командой down (сохраняя именованные тома).',
        expectedOutput: `NAME            IMAGE             STATUS
lab-web-1       lab-web           Up 5 seconds
lab-cache-1     redis:7-alpine    Up 5 seconds`,
        tip: 'Официальная спецификация использует имя файла compose.yaml (старое docker-compose.yml тоже поддерживается).',
      },
    ],
    mistakes: [
      {
        id: 'dk-m-1',
        symptom: 'После обновления контейнера исчезли все записи из базы данных.',
        cause: 'Данные хранились внутри временной файловой системы контейнера без volume.',
        howToFind: 'Проверьте секцию volumes: в compose.yaml или флаг -v в docker run.',
        fix: 'Подключите именованный том или bind mount для каталога с БД.',
      },
      {
        id: 'dk-m-2',
        symptom: 'Порт сервиса неожиданно доступен всей локальной сети, хотя UFW включён.',
        cause: 'Docker напрямую добавляет правила iptables при публикации -p 8080:8000.',
        howToFind: 'Посмотрите docker ps — если в PORTS указано 0.0.0.0:8080, порт открыт наружу.',
        fix: 'Публикуйте внутренние сервисы с префиксом 127.0.0.1:8080:8000.',
      },
      {
        id: 'dk-m-3',
        symptom: 'В образ попали .env, .git и гигантская папка .venv.',
        cause: 'Нет файла .dockerignore рядом с Dockerfile.',
        howToFind: 'Проверьте размер образа через docker images.',
        fix: 'Создайте .dockerignore и перечислите .git, .env, .venv, node_modules.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: контейнеризация локальной веб-утилиты',
      scenario:
        'Упакуйте простой статический сайт или Python HTTP-сервер в Docker с .dockerignore, запуском не от root и публикацией строго на 127.0.0.1.',
      steps: [
        'Создайте файл .dockerignore (.git, .env, .venv).',
        'Напишите Dockerfile на основе python:3.12-slim с пользователем appuser.',
        'Поднимите сервис через compose.yaml командой docker compose up -d.',
        'Проверьте ответ curl -I http://127.0.0.1:8080 и посмотрите логи docker compose logs.',
      ],
      solutionTitle: 'Минимальная проверка и запуск',
      solutionCommands: `printf ".git\\n.env\\n.venv\\n" > .dockerignore
docker compose up -d --build
docker compose ps
curl -sI http://127.0.0.1:8080 | head -n 5
docker compose down`,
      solutionNotes:
        'Команда docker compose up -d --build принудительно пересоберёт образ, если вы поменяли Dockerfile или код.',
    },
    quiz: [
      {
        id: 1,
        question: 'Какой флаг запускает docker compose up в фоновом режиме?',
        options: ['--bg', '-d / --detach', '--hidden', '--silent'],
        correctIndex: 1,
        explanation:
          'Флаг -d (--detach) освобождает терминал и оставляет контейнеры работать в фоне.',
      },
      {
        id: 2,
        question: 'Зачем в Dockerfile копировать requirements.txt отдельно ДО остального кода (COPY . .)?',
        options: [
          'Иначе Python не найдёт файл',
          'Чтобы переиспользовать кэш слоя установки библиотек при частых правках кода',
          'Это уменьшает число ядер CPU',
          'Без этого не работает EXPOSE',
        ],
        correctIndex: 1,
        explanation:
          'Docker кэширует каждый слой. Пока requirements.txt не менялся, долгий шаг pip install берётся из кэша.',
      },
      {
        id: 3,
        question: 'Почему в docker run безопаснее писать -p 127.0.0.1:8080:8000 вместо -p 8080:8000?',
        options: [
          'Потому что так выше скорость диска',
          'Чтобы сервис слушал только loopback хоста, а не все сетевые интерфейсы в обход UFW',
          'Потому что порт 8080 работает только на loopback',
          'Так автоматически включается HTTPS',
        ],
        correctIndex: 1,
        explanation:
          'Явная привязка к 127.0.0.1 не позволяет внешним хостам подключиться напрямую к контейнеру.',
      },
    ],
    sources: [
      {
        title: 'Docker Documentation — docker compose up',
        url: 'https://docs.docker.com/reference/cli/docker/compose/up/',
        domain: 'docs.docker.com',
        status: 'Открытая официальная документация; проверены флаги -d и --build.',
      },
      {
        title: 'Killercoda — Docker Playground',
        url: 'https://killercoda.com/',
        domain: 'killercoda.com',
        status: 'Бесплатные браузерные сценарии (для части сценариев нужен аккаунт).',
      },
    ],
  },

  k8s: {
    meta: DEVOPS_K8S_META,
    plainIntro: [
      'Когда контейнеров становится десятки на нескольких серверах, руками их перезапускать и распределять невозможно. Kubernetes (K8s) — это оркестратор: вы описываете в YAML «хочу 3 копии этого приложения и внутренний адрес», а кластер сам следит за состоянием.',
      'Если сервер с одним контейнером упал, Kubernetes автоматически поднимет замену на живом узле.',
      'Важная деталь по безопасности: по умолчанию внутри кластера сеть «плоская» — любой Pod может достучаться до любого Pod. Чтобы ограничить трафик (L3/L4), применяют NetworkPolicy, но работать они будут только если установлен CNI-плагин с их поддержкой (например, Calico или Cilium).',
    ],
    analogyTitle: 'Пример из жизни: диспетчерская такси вместо водителя',
    analogyText:
      'Docker run — это как самому завести машину и поехать. Kubernetes — это диспетчер: вы говорите «нужны 3 машины на линии», а он сам заменит сломавшуюся машину и направит пассажиров по одному номеру телефона (Service).',
    conceptsTitle: 'Четыре главных объекта Kubernetes',
    concepts: [
      {
        title: 'Pod',
        subtitle: 'Минимальная единица запуска',
        body: 'Оборачивает один (реже несколько) контейнер со своим IP-адресом внутри кластера. Поды временны — при пересоздании IP меняется.',
        benefit: 'Единый жизненный цикл и сетевое пространство.',
      },
      {
        title: 'Deployment',
        subtitle: 'Контроль реплик и обновлений',
        body: 'Следит, чтобы всегда работало нужное число подов (replicas: 2), и обновляет версии плавно без простоя.',
        benefit: 'Самовосстановление и простой откат (rollout undo).',
      },
      {
        title: 'Service',
        subtitle: 'Постоянный адрес и балансировка',
        body: 'Находит живые поды по меткам (selector) и даёт им стабильное DNS-имя и виртуальный IP.',
        benefit: 'Клиентам не нужно знать меняющиеся IP подов.',
      },
      {
        title: 'NetworkPolicy',
        subtitle: 'Firewall внутри кластера (L3/L4)',
        body: 'Изолирует выбранные поды и разрешает только нужный Ingress/Egress трафик по меткам, namespace или CIDR. Требует поддержки CNI (Calico/Cilium/Antrea).',
        benefit: 'Ограничивает перемещение атакующего внутри кластера.',
      },
    ],
    commands: [
      {
        id: 'k8s-deploy',
        title: 'Манифест Deployment + Service для учебного приложения',
        command: `cat << 'EOF' > app.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web-demo
  template:
    metadata:
      labels:
        app: web-demo
    spec:
      containers:
        - name: nginx
          image: nginx:1.27-alpine
          ports:
            - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: web-demo-svc
spec:
  selector:
    app: web-demo
  ports:
    - port: 80
      targetPort: 80
EOF
kubectl apply -f app.yaml`,
        whatItDoes:
          'Декларативно создаёт 2 копии nginx и внутренний сервис web-demo-svc, который балансирует запросы между ними по метке app: web-demo.',
        expectedOutput: `deployment.apps/web-demo created
service/web-demo-svc created`,
        tip: 'Для локального учебного кластера отлично подходят minikube, kind или k3s — не нужен платный облачный кластер.',
      },
      {
        id: 'k8s-inspect',
        title: 'Диагностика подов, событий и логов',
        command: `kubectl get pods,svc -l app=web-demo
kubectl describe deployment web-demo
kubectl logs -l app=web-demo --tail=15`,
        whatItDoes:
          'Показывает статус подов и IP сервиса, выводит подробную карточку Deployment со всеми событиями (Events) и читает свежие логи.',
        expectedOutput: `NAME                           READY   STATUS    RESTARTS   AGE
pod/web-demo-7c9f4d8b5-k2x9p   1/1     Running   0          24s
pod/web-demo-7c9f4d8b5-m4n1q   1/1     Running   0          24s`,
        tip: 'Если под завис в Pending или CrashLoopBackOff, почти всегда причина сразу видна в конце вывода kubectl describe pod <имя>.',
      },
      {
        id: 'k8s-netpol',
        title: 'Пример NetworkPolicy (разрешить доступ только от client)',
        command: `cat << 'EOF' > netpol.yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-client-only
spec:
  podSelector:
    matchLabels:
      app: web-demo
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              role: client
      ports:
        - protocol: TCP
          port: 80
EOF
kubectl apply -f netpol.yaml`,
        whatItDoes:
          'Изолирует поды app: web-demo для входящего трафика (Ingress) и пропускает TCP/80 только от подов с меткой role: client.',
        expectedOutput: `networkpolicy.networking.k8s.io/allow-client-only created`,
        tip: 'Помните: сам API-сервер Kubernetes только хранит объект NetworkPolicy. Реальную фильтрацию пакетов выполняет CNI-плагин кластера (Calico, Cilium, Antrea и др.).',
      },
    ],
    mistakes: [
      {
        id: 'k8s-m-1',
        symptom: 'NetworkPolicy применена, но доступ всё равно открыт для всех подов.',
        cause: 'В учебном кластере используется базовый CNI-плагин без поддержки NetworkPolicy.',
        howToFind: 'Проверьте документацию своего кластера (в kindnet/базовом flannel политики не применяются).',
        fix: 'Для тестирования NetworkPolicy включите Calico или Cilium.',
      },
      {
        id: 'k8s-m-2',
        symptom: 'Service создан, но у него пустой список Endpoints (запросы не доходят).',
        cause: 'Метка в spec.selector у Service не совпадает с metadata.labels в шаблоне Pod.',
        howToFind: 'Выполните kubectl get endpoints web-demo-svc.',
        fix: 'Сверьте точное написание ключей и значений в selector и labels.',
      },
      {
        id: 'k8s-m-3',
        symptom: 'Под в статусе ImagePullBackOff.',
        cause: 'Опечатка в имени или теге Docker-образа либо нет доступа к приватному реестру.',
        howToFind: 'Выполните kubectl describe pod <имя> и посмотрите раздел Events.',
        fix: 'Исправьте тег образа и выполните kubectl apply -f app.yaml.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: запуск, масштабирование и диагностика в кластере',
      scenario:
        'В браузерном стенде Killercoda или локальном kind/minikube разверните учебный Deployment, увеличьте число реплик и проверьте работу Service.',
      steps: [
        'Примените app.yaml из урока и дождитесь статуса 1/1 Running для обоих подов.',
        'Увеличьте число реплик до 3 командой kubectl scale deployment web-demo --replicas=3.',
        'Проверьте kubectl get endpoints web-demo-svc — должно появиться 3 IP-адреса.',
        'Пробросьте порт локально kubectl port-forward svc/web-demo-svc 8081:80 и проверьте curl -I http://127.0.0.1:8081.',
      ],
      solutionTitle: 'Команды выполнения',
      solutionCommands: `kubectl apply -f app.yaml
kubectl scale deployment web-demo --replicas=3
kubectl get pods -l app=web-demo
kubectl get endpoints web-demo-svc
kubectl port-forward svc/web-demo-svc 8081:80`,
      solutionNotes:
        'После завершения удалите учебные объекты: kubectl delete -f app.yaml netpol.yaml.',
    },
    quiz: [
      {
        id: 1,
        question: 'Какой объект Kubernetes даёт стабильное DNS-имя и балансировку поверх временных подов?',
        options: ['NetworkPolicy', 'Service', 'ConfigMap', 'Dockerfile'],
        correctIndex: 1,
        explanation:
          'Service отслеживает живые поды по меткам (selector) и предоставляет постоянную точку входа.',
      },
      {
        id: 2,
        question: 'Что обязательно нужно для реального применения правил NetworkPolicy в кластере?',
        options: [
          'Установить GitHub Actions',
          'Использовать CNI-плагин, поддерживающий NetworkPolicy (например, Calico или Cilium)',
          'Запустить под от root',
          'Удалить Service',
        ],
        correctIndex: 1,
        explanation:
          'Сам Kubernetes хранит манифест NetworkPolicy, но пакеты фильтрует исключительно сетевой плагин CNI.',
      },
      {
        id: 3,
        question: 'Какой командой удобнее всего узнать причину статуса Pending или ImagePullBackOff у пода?',
        options: [
          'kubectl describe pod <имя>',
          'docker images',
          'kubectl scale --replicas=0',
          'git status',
        ],
        correctIndex: 0,
        explanation:
          'Раздел Events в выводе kubectl describe показывает подробные ошибки планировщика и загрузки образа.',
      },
    ],
    sources: [
      {
        title: 'Kubernetes Docs — Network Policies',
        url: 'https://kubernetes.io/docs/concepts/services-networking/network-policies/',
        domain: 'kubernetes.io',
        status: 'Открытая официальная документация; проверены CNI-требования и структура манифеста.',
      },
      {
        title: 'Killercoda — Kubernetes Scenarios',
        url: 'https://killercoda.com/',
        domain: 'killercoda.com',
        status: 'Бесплатный браузерный кластер для практики (может потребоваться вход).',
      },
    ],
  },

  cicd: {
    meta: DEVOPS_CICD_META,
    plainIntro: [
      'CI/CD расшифровывается как Continuous Integration / Continuous Delivery: непрерывная проверка кода и автоматическая доставка готового проекта пользователю.',
      'С GitHub Actions каждый push или Pull Request запускает чистую виртуальную машину, которая ставит зависимости, проверяет типы/линтер, гоняет тесты и собирает проект — ещё до того, как сломанный код попадёт на сайт.',
      'А для статического сайта вроде NetGuard (Vite + React) связка GitHub → Cloudflare Pages автоматически пересобирает и публикует папку dist за минуту после каждого коммита в main.',
    ],
    analogyTitle: 'Пример из жизни: автоматический контроль качества на конвейере',
    analogyText:
      'Вместо того чтобы вручную проверять каждую деталь на глаз перед отправкой клиенту, конвейер сам пропускает её через датчики (линтер, тесты, сборка). Если деталь с браком — лампа загорается красным и дальше она не едет.',
    conceptsTitle: 'Как устроен workflow в GitHub Actions',
    concepts: [
      {
        title: 'on (Триггеры)',
        subtitle: 'Когда запускать пайплайн',
        body: 'Обычно ставят push в ветку main и pull_request, чтобы проверять каждую доработку.',
        benefit: 'Баги ловятся до слияния веток.',
      },
      {
        title: 'jobs & steps',
        subtitle: 'Шаги проверки на чистом runner',
        body: 'Например: checkout кода → установка Node/Python → npm run lint → npm run build (или pytest -v).',
        benefit: 'Исключается проблема «у меня локально работало».',
      },
      {
        title: 'GitHub Secrets',
        subtitle: 'Безопасные ключи для CI',
        body: 'Токены деплоя и API хранятся в Settings → Secrets and variables → Actions, а не внутри YAML-файла.',
        benefit: 'Секреты маскируются в логах сборки.',
      },
      {
        title: 'Принцип минимальных прав',
        subtitle: 'Блок permissions в YAML',
        body: 'По умолчанию давайте GITHUB_TOKEN только право чтения кода (contents: read).',
        benefit: 'Снижает ущерб при ошибке в стороннем action.',
      },
    ],
    commands: [
      {
        id: 'ci-web',
        title: 'Workflow проверки Vite/React перед деплоем (.github/workflows/ci.yml)',
        command: `mkdir -p .github/workflows
cat << 'EOF' > .github/workflows/ci.yml
name: CI Check

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  build-and-lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run build
EOF`,
        whatItDoes:
          'При каждом push в main и каждом PR устанавливает точные версии пакетов (npm ci), проверяет TypeScript (npm run lint) и собирает production-бандл (npm run build).',
        expectedOutput: `✓ actions/checkout@v4
✓ npm ci
✓ npm run lint
✓ npm run build`,
        tip: 'В CI используйте npm ci вместо npm install — он строже проверяет package-lock.json и работает быстрее.',
      },
      {
        id: 'ci-python',
        title: 'Аналогичная проверка Python-части NetGuard',
        command: `cat << 'EOF' > .github/workflows/python-ci.yml
name: Python Tests

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: python3 -m py_compile netguard/*.py
      - run: python3 -m unittest discover -s tests -v
EOF`,
        whatItDoes:
          'Проверяет синтаксис всех Python-модулей NetGuard и запускает автоматические тесты без единой сторонней зависимости.',
        expectedOutput: `Ran 10 tests in 0.04s
OK`,
        tip: 'Зелёный значок ✓ в шапке репозитория GitHub сразу производит сильное впечатление на работодателя.',
      },
    ],
    mistakes: [
      {
        id: 'ci-m-1',
        symptom: 'YAML не запускается: ошибка отступов (indentation error).',
        cause: 'В YAML использованы табы вместо пробелов или сбито выравнивание на 2 пробела.',
        howToFind: 'Откройте вкладку Actions в GitHub — она сразу покажет номер строки.',
        fix: 'Используйте только пробелы (по 2 на уровень вложенности).',
      },
      {
        id: 'ci-m-2',
        symptom: 'Токен деплоя случайно вставлен прямо в env: внутри ci.yml.',
        cause: 'Неправильное хранение секретов.',
        howToFind: 'Проверьте все YAML-файлы на строки похожие на ключи/токены.',
        fix: 'Немедленно перевыпустите токен и передавайте его только через GitHub Secrets: ${{ secrets.MY_TOKEN }}.',
      },
      {
        id: 'ci-m-3',
        symptom: 'Пайплайн не падает при сломанных типах, потому что запущен только npm run build.',
        cause: 'Vite/bundler может пропускать часть проверок TypeScript.',
        howToFind: 'Сверьте шаги YAML с разделом scripts в package.json.',
        fix: 'Добавьте отдельный шаг npm run lint (tsc --noEmit) перед сборкой.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: зелёный пайплайн для своего репозитория',
      scenario:
        'Добавьте файл .github/workflows/ci.yml в свой репозиторий NetGuard на GitHub и убедитесь, что он автоматически проверяет код и готовит проект к Cloudflare Pages.',
      steps: [
        'Создайте папку .github/workflows/ и положите туда ci.yml с правами contents: read.',
        'Создайте ветку feat/ci, закоммитьте файл и отправьте его на GitHub (git push -u origin feat/ci).',
        'Откройте Pull Request и дождитесь зелёной галочки во вкладке Checks / Actions.',
        'Подключите репозиторий к Cloudflare Pages (Build command: npm run build, Output directory: dist).',
      ],
      solutionTitle: 'Команды отправки ветки',
      solutionCommands: `git switch -c feat/ci
git add .github/workflows/ci.yml
git commit -m "ci: add lint and build workflow"
git push -u origin feat/ci`,
      solutionNotes:
        'После проверки в PR выполните Merge — и Cloudflare Pages автоматически опубликует свежую версию сайта.',
    },
    quiz: [
      {
        id: 1,
        question: 'Где правильно хранить токены деплоя для GitHub Actions?',
        options: [
          'Прямо внутри .github/workflows/ci.yml',
          'В файле README.md',
          'В настройках репозитория GitHub Secrets (${{ secrets.* }})',
          'В названии ветки',
        ],
        correctIndex: 2,
        explanation:
          'Secrets зашифрованы, не видны в коде и автоматически скрываются в логах сборки.',
      },
      {
        id: 2,
        question: 'Зачем в workflow добавляют блок permissions: contents: read?',
        options: [
          'Чтобы ускорить npm ci',
          'Чтобы соблюсти принцип минимальных прав для токена GITHUB_TOKEN',
          'Без него не работает Ubuntu',
          'Чтобы отключить тесты',
        ],
        correctIndex: 1,
        explanation:
          'Если пайплайну нужно только читать код для проверки и сборки, давать ему права на запись избыточно и небезопасно.',
      },
      {
        id: 3,
        question: 'Какую папку вывода указывает Cloudflare Pages для стандартной сборки Vite?',
        options: ['node_modules', 'src', 'dist', '.github'],
        correctIndex: 2,
        explanation:
          'Команда npm run build (vite build) складывает готовые статические файлы сайта в папку dist.',
      },
    ],
    sources: [
      {
        title: 'GitHub Actions Official Docs',
        url: 'https://docs.github.com/actions',
        domain: 'docs.github.com',
        status: 'Открытая официальная документация по workflow, secrets и permissions.',
      },
      {
        title: 'Cloudflare Pages — Vite Deployment Guide',
        url: 'https://developers.cloudflare.com/pages/framework-guides/deploy-a-vite3-project/',
        domain: 'developers.cloudflare.com',
        status: 'Открытая официальная инструкция по деплою Vite на Cloudflare Pages.',
      },
    ],
  },
};
